import { describe, expect, test } from "bun:test";
import { targetPath } from "@/follow/target-path";
import type { VideoElement } from "@/timeline";
import { packCorrections } from "@/tracking/stabilization-data";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { filmedMoment, maskAt, type MaskPath, pathForTarget } from "../follow-path";
import type { EllipseMask, FreeformPathMask, Mask } from "../types";

const s = (value: number) => mediaTime({ ticks: Math.round(value * TICKS_PER_SECOND) });
const picture = { width: 1280, height: 720 };
const mediaAssets = [{ id: "file", ...picture }];
const clipWith = (change: Partial<VideoElement> = {}): VideoElement => ({
	id: "clip",
	type: "video",
	name: "clip",
	mediaId: "file",
	startTime: s(5),
	duration: s(4),
	trimStart: s(0.5),
	trimEnd: s(0.5),
	params: {},
	...change,
});
/** Wanders, grows and turns. */
const track = {
	samples: Array.from({ length: 151 }, (_, i) => ({ time: i / 30, x: 0.3 + 0.2 * Math.sin(i / 40), y: 0.4 + i / 1000, scale: 1 + i / 200, rotation: i / 5, confidence: 1 })),
};
const stabilizer: VideoElement["stabilizer"] = {
	mode: "smooth",
	smoothness: 50,
	maxZoom: 25,
	from: 0,
	to: 5,
	solved: packCorrections({
		corrections: Array.from({ length: 51 }, (_, i) => ({ time: i / 10, dx: 0.03 * Math.sin(i / 5), dy: 0.02 * Math.cos(i / 7), rotation: 4 * Math.sin(i / 9), scale: 1.1 })),
		zoom: 1.1,
		isLimited: false,
	}),
};
const plain = { feather: 0, inverted: false, strokeColor: "#ffffff", strokeWidth: 0, strokeAlign: "center" as const };
const oval = (params: Partial<EllipseMask["params"]> = {}): EllipseMask => ({
	id: "oval",
	type: "ellipse",
	params: { ...plain, centerX: 0, centerY: 0, width: 0.2, height: 0.3, rotation: 0, scale: 1, ...params },
});
const at = (element: VideoElement, seconds: number) => filmedMoment({ element, mediaAssets, time: s(seconds) });
const tied = <TMask extends Mask>({ mask, clip, seconds, withSize = true, withTurn = true }: { mask: TMask; clip: VideoElement; seconds: number; withSize?: boolean; withTurn?: boolean }): TMask => {
	const moment = at(clip, seconds);
	if (!moment) throw new Error("no moment");
	return { ...mask, path: pathForTarget({ track, moment, withSize, withTurn }) };
};
const near = (actual: Mask["params"], wanted: Mask["params"], digits = 6) => {
	for (const key of ["centerX", "centerY"] as const) expect(actual[key]).toBeCloseTo(wanted[key], digits);
	expect(Math.cos(((actual.rotation - wanted.rotation) * Math.PI) / 180)).toBeCloseTo(1, digits);
	if ("width" in actual && "width" in wanted) {
		expect(actual.width).toBeCloseTo(wanted.width, digits);
		expect(actual.height).toBeCloseTo(wanted.height, digits);
	}
};

describe("a mask that moves with a target", () => {
	const variants: Record<string, Partial<VideoElement>> = {
		"a plain clip": {},
		"a steadied one": { stabilizer },
		"one at double speed": { duration: s(2), retime: { rate: 2 } },
		"one played backwards": { retime: { rate: 1, reverse: true }, stabilizer },
		"one with changing speed": { retime: { rate: 1, curve: [{ at: 0, rate: 0.5 }, { at: s(1), rate: 2 }] }, duration: s(2) },
	};

	for (const [name, change] of Object.entries(variants)) {
		test(`stays on it in ${name}`, () => {
			const clip = clipWith(change);
			// The path also has the frame just past each end.
			const moments = targetPath({ clip, track, canvas: { width: 1080, height: 1920 }, picture }).filter(({ time }) => time >= clip.startTime && time <= clip.startTime + clip.duration);
			const pick = (share: number) => moments[Math.round(share * (moments.length - 1))];
			const start = pick(0.3);
			const seconds = start.time / TICKS_PER_SECOND;
			const mask = tied({ mask: oval({ centerX: start.picture.x - 0.5, centerY: start.picture.y - 0.5 }), clip, seconds });
			for (const share of [0, 0.25, 0.6, 1]) {
				const there = pick(share);
				const { params } = maskAt({ mask, moment: at(clip, there.time / TICKS_PER_SECOND) });
				expect(params.centerX + 0.5).toBeCloseTo(there.picture.x, 3);
				expect(params.centerY + 0.5).toBeCloseTo(there.picture.y, 3);
				expect(params.width / 0.2).toBeCloseTo(there.picture.scale / start.picture.scale, 1);
			}
		});
	}

	test("doesn't jump when it is tied, wherever it lies", () => {
		const clip = clipWith({ stabilizer });
		const mask = oval({ centerX: 0.31, centerY: -0.22, rotation: 350 });
		near(maskAt({ mask: tied({ mask, clip, seconds: 7 }), moment: at(clip, 7) }).params, mask.params);
	});

	test("keeps its place beside the target while that turns and grows", () => {
		const clip = clipWith();
		const mask = tied({ mask: oval({ centerX: 0.2 }), clip, seconds: 5 });
		const beside = (seconds: number) => {
			const shown = maskAt({ mask, moment: at(clip, seconds) });
			const { rest } = shown.path as MaskPath;
			const x = (shown.params.centerX + 0.5 - rest.x) * picture.width;
			const y = (shown.params.centerY + 0.5 - rest.y) * picture.height;
			return { away: Math.hypot(x, y) / rest.scale, turn: (Math.atan2(y, x) * 180) / Math.PI - rest.rotation };
		};
		const [first, last] = [beside(5), beside(8.9)];
		expect(last.away).toBeCloseTo(first.away, 6);
		expect(last.turn).toBeCloseTo(first.turn, 6);
	});

	test("saved as it lies at one moment, it still lies the same at all others", () => {
		const clip = clipWith({ stabilizer });
		const mask = tied({ mask: oval({ centerX: -0.1, centerY: 0.15, rotation: 30 }), clip, seconds: 5 });
		const saved = maskAt({ mask, moment: at(clip, 8) });
		for (const seconds of [5, 6.3, 9]) near(maskAt({ mask: saved, moment: at(clip, seconds) }).params, maskAt({ mask, moment: at(clip, seconds) }).params);
	});

	test("size and turning can be left out", () => {
		const clip = clipWith();
		const mask = tied({ mask: oval({ rotation: 10 }), clip, seconds: 5, withSize: false, withTurn: false });
		const { params } = maskAt({ mask, moment: at(clip, 8) });
		expect([params.width, params.height, params.rotation]).toEqual([0.2, 0.3, 10]);
		expect(params.centerX).not.toBeCloseTo(0, 2);
	});

	test("both halves of a cut clip go on as before", () => {
		const clip = clipWith();
		const mask = tied({ mask: oval(), clip, seconds: 6 });
		const right = clipWith({ startTime: s(7), duration: s(2), trimStart: s(2.5) });
		near(maskAt({ mask, moment: at(right, 8) }).params, maskAt({ mask, moment: at(clip, 8) }).params);
	});

	test("drawn shapes grow by their scale", () => {
		const clip = clipWith();
		const shape: FreeformPathMask = { id: "pen", type: "freeform", params: { ...plain, path: [], closed: true, centerX: 0, centerY: 0, rotation: 0, scale: 1 } };
		const { rest } = tied({ mask: shape, clip, seconds: 5 }).path as MaskPath;
		const shown = maskAt({ mask: tied({ mask: shape, clip, seconds: 5 }), moment: at(clip, 8) });
		expect(shown.params.scale).toBeCloseTo((shown.path as MaskPath).rest.scale / rest.scale, 6);
	});

	test("stands still when the clip shows other footage, or none", () => {
		const mask = tied({ mask: oval(), clip: clipWith(), seconds: 5 });
		expect(maskAt({ mask, moment: at(clipWith({ mediaId: "other" }), 8) })).toBe(mask);
		expect(maskAt({ mask, moment: null })).toBe(mask);
	});

	test("the path is kept short", () => {
		const still = { samples: track.samples.map((sample) => ({ ...sample, x: 0.5, y: 0.5, scale: 1, rotation: 0 })) };
		const moment = at(clipWith(), 5);
		if (!moment) throw new Error("no moment");
		expect(Object.values(pathForTarget({ track: still, moment, withSize: true, withTurn: true }).track).map((points) => points.length)).toEqual([1, 1, 1, 1]);
	});

	test("moments outside the clip count as its ends", () => {
		expect(at(clipWith(), 0)?.fileSeconds).toBeCloseTo(0.5, 6);
		expect(at(clipWith(), 100)?.fileSeconds).toBeCloseTo(4.5, 6);
		expect(filmedMoment({ element: { ...clipWith(), type: "image" } as never, mediaAssets, time: s(5) })).toBeNull();
	});
});
