// Writes into a clip what another one did to it, so it stays where it is once
// the two are taken apart.

import { hasExpression } from "@/animation";
import { isLeafChannelData } from "@/animation/channel-data";
import { isScalarChannel } from "@/animation/interpolation";
import { setChannel } from "@/animation/keyframes";
import type { ElementAnimations, ScalarAnimationChannel, ScalarAnimationKey } from "@/animation/types";
import { bakeSettings } from "@/follow/target-path";
import type { ParamValues } from "@/params";
import { buildTransformFromParams, type Transform } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import type { Matrix } from "@/text/animation/matrix";
import type { VisualElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { carry, growthOf, isEven, nearestTurn, turnOf } from "./pose";

const SETTINGS = [
	{ path: "transform.positionX", read: ({ position }: Transform) => position.x },
	{ path: "transform.positionY", read: ({ position }: Transform) => position.y },
	{ path: "transform.scaleX", read: ({ scaleX }: Transform) => scaleX },
	{ path: "transform.scaleY", read: ({ scaleY }: Transform) => scaleY },
	{ path: "transform.rotate", read: ({ rotate }: Transform) => rotate },
] as const;

const PIXEL = 1 / 3;

export type Settled = Pick<VisualElement, "params" | "animations">;

const asParams = (transform: Transform): ParamValues => Object.fromEntries(SETTINGS.map(({ path, read }) => [path, read(transform)]));

function channelAt({ animations, path }: { animations: ElementAnimations | undefined; path: string }): ScalarAnimationChannel | null {
	const data = animations?.[path];
	return isLeafChannelData(data) && isScalarChannel(data) ? data : null;
}

const keysOf = (at: Parameters<typeof channelAt>[0]): ScalarAnimationKey[] => channelAt(at)?.keys ?? [];

/** Keyframes keep their times and their easing where each setting can be changed by itself. */
function shiftKeys({ element, by }: { element: VisualElement; by: Matrix }): Settled {
	const [growth, turn] = [growthOf(by), turnOf(by)];
	const placed = buildTransformFromParams({ params: element.params });
	const change = (path: string): { times: number; plus: number } => {
		if (path === "transform.positionX") return { times: growth, plus: by[4] };
		if (path === "transform.positionY") return { times: growth, plus: by[5] };
		return path === "transform.rotate" ? { times: 1, plus: turn } : { times: growth, plus: 0 };
	};
	let { animations } = element;
	for (const { path } of SETTINGS) {
		const channel = channelAt({ animations, path });
		if (!channel || channel.keys.length === 0) continue;
		const { times, plus } = change(path);
		const bend = (handle: ScalarAnimationKey["leftHandle"]) => handle && { ...handle, dv: handle.dv * times };
		const moved = channel.keys.map((key) => ({ ...key, value: key.value * times + plus, leftHandle: bend(key.leftHandle), rightHandle: bend(key.rightHandle) }));
		animations = setChannel({ animations, propertyPath: path, channel: { ...channel, keys: moved } });
	}
	return { animations, params: { ...element.params, ...asParams(carry({ by, pose: placed })) } };
}

/** Works out every frame, for formulas and for movement that a turn mixes up. */
function writeFrames({ element, by, fps }: { element: VisualElement; by: Matrix; fps: number }): Settled {
	const { params, animations, duration } = element;
	const baseTransform = buildTransformFromParams({ params });
	const step = TICKS_PER_SECOND / fps;
	const times = new Set<number>([duration]);
	for (let time = 0; time < duration; time += step) times.add(Math.round(time));
	for (const { path } of SETTINGS) {
		for (const { time } of keysOf({ animations, path })) if (time > 0 && time < duration) times.add(time);
	}
	let last: number | null = null;
	const frames = [...times]
		.sort((a, b) => a - b)
		.map((time) => {
			const pose = carry({ by, pose: resolveTransformAtTime({ baseTransform, animations, localTime: time }) });
			last = last === null ? pose.rotate : nearestTurn({ angle: pose.rotate, near: last });
			return { time, pose: { ...pose, rotate: last } };
		});
	const size = Math.max(0.01, ...frames.map(({ pose }) => Math.abs(pose.scaleX)));
	const tolerance = (path: string) => (path.startsWith("transform.position") ? PIXEL : path === "transform.rotate" ? 0.1 : 0.002 * size);
	// Without the old ones, as a formula would work on what is written here.
	const others = Object.entries(animations ?? {}).filter(([path]) => !SETTINGS.some((setting) => setting.path === path));
	const baked = bakeSettings({
		animations: others.length > 0 ? Object.fromEntries(others) : undefined,
		settings: SETTINGS.map(({ path, read }) => ({ propertyPath: path, points: frames.map(({ time, pose }) => ({ time, value: read(pose) })), tolerance: tolerance(path) })),
	});
	return { animations: baked.animations, params: { ...params, ...asParams(frames[0].pose), ...baked.still } };
}

/** The clip's own settings with `by` worked into them. It then looks the same without the clip that moved it. */
export function settle({ element, by, fps }: { element: VisualElement; by: Matrix; fps: number }): Settled {
	const { params, animations } = element;
	const isMoving = SETTINGS.some(({ path }) => animations?.[path]);
	if (!isMoving) return { animations, params: { ...params, ...asParams(carry({ by, pose: buildTransformFromParams({ params }) })) } };
	const hasFormula = SETTINGS.some(({ path }) => hasExpression(animations?.[path]));
	const isTurned = Math.abs(turnOf(by)) > 1e-4;
	const wanders = keysOf({ animations, path: "transform.positionX" }).length + keysOf({ animations, path: "transform.positionY" }).length > 0;
	return hasFormula || !isEven(by) || (isTurned && wanders) ? writeFrames({ element, by, fps }) : shiftKeys({ element, by });
}
