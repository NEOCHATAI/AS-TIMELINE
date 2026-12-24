// The blur of a clip that moves while the shutter is open, as a film camera shows
// it. The clip only says that it wants it; how long the shutter stays open counts
// for the whole project.

import { hasMotion } from "@/motion/resolve-motion";
import type { Transform } from "@/rendering";
import type { CameraSettings, ClipSpace } from "@/space/camera";
import { cameraAt } from "@/space/camera-layer";
import { IS_3D_KEY } from "@/space/clip-params";
import { resolveClipSpace } from "@/space/clip-space";
import type { SceneTracks, TScene, VisualElement } from "@/timeline";
import type { Rig } from "./rig";
import { compositingOf } from "./types";

/** Degrees of a full turn that the shutter is open: 360 is as long as a frame lasts. */
export const SHUTTER = { standard: 180, min: 30, max: 720 } as const;

/** Kept on the main track, like the main volume: there is one, and it goes wherever the timeline goes. */
type WithShutter = SceneTracks["main"] & { shutterAngle?: number };

const isAngle = (value: unknown): value is number => typeof value === "number" && value >= SHUTTER.min && value <= SHUTTER.max;

export function shutterAngleOf({ main }: SceneTracks): number {
	const { shutterAngle }: WithShutter = main;
	return isAngle(shutterAngle) ? shutterAngle : SHUTTER.standard;
}

/** Every timeline of the project gets the same shutter. Ones that have it already are left alone. */
export function withShutterAngle({ scenes, angle }: { scenes: readonly TScene[]; angle: number }): TScene[] {
	return scenes.map((scene) => {
		if (shutterAngleOf(scene.tracks) === angle) return scene;
		const main: WithShutter = { ...scene.tracks.main, shutterAngle: angle };
		return { ...scene, tracks: { ...scene.tracks, main } };
	});
}

/** How a clip lies at one moment. */
export interface Moment {
	pose: Transform;
	/** Set for a clip that stands in space, which the camera can move past too. */
	space: ClipSpace | null;
	camera?: CameraSettings;
}

/** While one frame is taken. */
export interface Shutter {
	from: number;
	to: number;
	now: number;
	/** The preview takes fewer steps. */
	isPreview: boolean;
	momentAt: (time: number) => Moment;
}

/** `frame` is how much of this timeline goes by in one frame of the video. */
export type OpenShutter = (at: { time: number; frame: number }) => Shutter;

/** Saves looking for movement in clips that have nothing to move them. */
function canMove(element: VisualElement): boolean {
	const { params, animations = {} } = element;
	return Object.keys(animations).length > 0 || hasMotion({ params }) || compositingOf(element).parent !== undefined || params[IS_3D_KEY] === true;
}

/** Null for a clip without motion blur. */
export function shutterFor({
	element,
	tracks,
	rig,
	angle,
	isPreview = false,
}: {
	element: VisualElement;
	tracks: SceneTracks;
	rig: Rig;
	angle: number;
	isPreview?: boolean;
}): OpenShutter | null {
	if (!compositingOf(element).motionBlur || !canMove(element)) return null;
	const { startTime, duration, params, animations } = element;
	const momentAt = (time: number): Moment => {
		const space = resolveClipSpace({ params, animations, localTime: Math.min(duration, time - startTime) });
		return { pose: rig.poseOf({ element, time }), space, camera: space ? cameraAt({ tracks, time }) : undefined };
	};
	return ({ time, frame }) => {
		const half = (frame * angle) / 720;
		return {
			now: time,
			// There is no clip before its first frame or after its last one.
			from: Math.max(time - half, Math.min(startTime, time)),
			to: Math.min(time + half, Math.max(startTime + duration, time)),
			isPreview,
			momentAt,
		};
	};
}
