import { describe, expect, test } from "bun:test";
import { frameDifference } from "@/analysis/scene-cuts";
import { at, video } from "@/editing/__tests__/open-project";
import type { FollowedTarget } from "@/follow/follow-store";
import { getFileTimeAtClipTime } from "@/retime";
import { TICKS_PER_SECOND } from "@/wasm";
import { contentOf, cutOnTimeline, likelyCuts, lookTimes, targetAt } from "../look-at-clip";
import { frameOf, person, plainWall, room } from "./film";

const FRAME = TICKS_PER_SECOND / 30;

describe("when to look", () => {
	test("evenly, from the first frame to the last", () => {
		const times = lookTimes({ duration: at(10) });
		expect(times[0]).toBe(0);
		expect(times.at(-1)).toBeLessThan(at(10));
		expect(times.at(-1)).toBeGreaterThan(at(9.95));
		expect(times).toHaveLength(51);
		expect(lookTimes({ duration: 0 })).toEqual([0, 0]);
	});

	test("a cut between two looks is found, movement isn't one", () => {
		const walkThenCut = Array.from({ length: 30 }, (_, index) => frameOf(index < 15 ? person({ x: 0.2 + index * 0.03, behind: room() }) : person({ x: 0.5, behind: plainWall })));
		const differences = walkThenCut.map(({ rgba }, index) => (index === 0 ? 0 : frameDifference(walkThenCut[index - 1].rgba, rgba)));
		expect(likelyCuts(differences)).toEqual([15]);
		expect(likelyCuts([0, 0.01])).toEqual([]);
	});
});

describe("a cut in the file on the timeline", () => {
	// The first frame of the timeline that shows the new shot, and none before it.
	const isAfter = (clip: ReturnType<typeof video>, ticks: number, cut: number, isBackwards = false) => {
		const seconds = getFileTimeAtClipTime({ footage: clip, clipTime: ticks }) / TICKS_PER_SECOND;
		return isBackwards ? seconds < cut - 1e-6 : seconds >= cut - 1e-6;
	};

	for (const [name, retime, from] of [["as filmed", undefined, 2], ["twice as fast", { rate: 2 }, 2], ["slowed down", { rate: 0.4 }, 4], ["backwards", { rate: 1, reverse: true }, 2]] as const) {
		test(name, () => {
			const clip = video("a", 3, 5, { from, retime });
			const isBackwards = name === "backwards";
			const ends = [0, clip.duration].map((clipTime) => getFileTimeAtClipTime({ footage: clip, clipTime }) / TICKS_PER_SECOND);
			// On a frame of 24 per second film, so between two frames of the timeline.
			const cut = Math.round(((ends[0] + ends[1]) / 2) * 24 + 1) / 24;
			const ticks = cutOnTimeline({ clip, fileSeconds: cut, frame: FRAME });
			expect(ticks % FRAME).toBe(0);
			expect(isAfter(clip, ticks, cut, isBackwards)).toBe(true);
			expect(isAfter(clip, ticks - FRAME, cut, isBackwards)).toBe(false);
		});
	}
});

test("a followed target counts where it was found, and nowhere else", () => {
	const sample = (time: number, x: number, confidence = 0.9) => ({ time, x, y: 0.4, scale: 2, rotation: 0, confidence });
	const target: FollowedTarget = { mediaId: "film", box: { x: 0.1, y: 0.3, width: 0.1, height: 0.2 }, track: { samples: [sample(1, 0.2), sample(1.1, 0.3), sample(2, 0.5, 0.1)] } };
	expect(targetAt({ target, fileSeconds: 1.09 })).toEqual({ x: 0.3, y: 0.4, width: 0.2, height: 0.4 });
	expect(targetAt({ target, fileSeconds: 1.6 })).toBeNull();
	expect(targetAt({ target, fileSeconds: 2 })).toBeNull();
	expect(targetAt({ target: { ...target, track: { samples: [] } }, fileSeconds: 1 })).toBeNull();
});

test("what a see-through picture has in it", () => {
	const frame = frameOf(plainWall);
	expect(contentOf(frame)).toBeUndefined();
	const rgba = Uint8ClampedArray.from(frame.rgba);
	for (let y = 0; y < 72; y++) for (let x = 0; x < 128; x++) if (x < 32 || x >= 96 || y < 54) rgba[(y * 128 + x) * 4 + 3] = 0;
	expect(contentOf({ ...frame, rgba })).toEqual({ left: 0.25, top: 0.75, width: 0.5, height: 0.25 });
	expect(contentOf({ ...frame, rgba: new Uint8ClampedArray(rgba.length) })).toBeUndefined();
});
