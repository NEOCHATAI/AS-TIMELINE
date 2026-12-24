// The camera sits on the timeline as an effect layer, so it can be trimmed,
// moved and keyframed like one. Where several overlap, the top one is used.

import { getElementLocalTime } from "@/animation";
import { resolveGraphicParamsAtTime } from "@/animation/graphic-param-channel";
import type { ParamValues } from "@/params";
import type { SceneTracks } from "@/timeline";
import { STANDARD_CAMERA, type CameraSettings } from "./camera";
import { CAMERA_TYPE, cameraParams } from "./camera-effect";

export function cameraSettings(params: ParamValues): CameraSettings {
	const settings = { ...STANDARD_CAMERA };
	for (const key of Object.keys(settings) as (keyof CameraSettings)[]) {
		const value = params[key];
		if (typeof value === "number" && Number.isFinite(value)) settings[key] = value;
	}
	return settings;
}

/** The camera that is filming at `time`, or undefined for the standard one. */
export function cameraAt({ tracks, time }: { tracks: SceneTracks; time: number }): CameraSettings | undefined {
	for (const track of tracks.overlay) {
		if (track.type !== "effect" || ("hidden" in track && track.hidden)) continue;
		for (const element of track.elements) {
			if (element.type !== "effect" || element.effectType !== CAMERA_TYPE || ("hidden" in element && element.hidden)) continue;
			if (time < element.startTime || time >= element.startTime + element.duration) continue;
			const localTime = getElementLocalTime({ timelineTime: time, elementStartTime: element.startTime, elementDuration: element.duration });
			return cameraSettings(resolveGraphicParamsAtTime({ params: element.params, definitions: cameraParams, animations: element.animations, localTime }));
		}
	}
	return undefined;
}
