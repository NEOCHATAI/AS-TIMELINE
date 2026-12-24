import { describe, expect, test } from "bun:test";
import { getSourceSpanAtClipTime } from "@/retime";
import type { AudioElement, RetimeConfig, SceneTracks, TimelineElement, VideoElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { cutBookmarks, cutRange } from "../cut-range";

const at = (seconds: number) => mediaTime({ ticks: Math.round(seconds * TICKS_PER_SECOND) });
const FILE = at(60);

function clip({
	id,
	start,
	length,
	trim = 0,
	retime,
	...rest
}: { id: string; start: number; length: number; trim?: number; retime?: RetimeConfig } & Partial<VideoElement>): VideoElement {
	const used = Math.round(getSourceSpanAtClipTime({ clipTime: at(length), retime }));
	return {
		id,
		type: "video",
		name: id,
		mediaId: "file",
		startTime: at(start),
		duration: at(length),
		trimStart: at(trim),
		trimEnd: mediaTime({ ticks: FILE - at(trim) - used }),
		sourceDuration: FILE,
		params: {},
		...(retime && { retime }),
		...rest,
	};
}

const song = (start: number, length: number): AudioElement => ({
	...clip({ id: "song", start, length }),
	type: "audio",
	sourceType: "upload",
});

const scene = (main: VideoElement[], audio: AudioElement[] = []): SceneTracks => ({
	overlay: [],
	main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: main },
	audio: audio.length > 0 ? [{ id: "music", name: "Music", type: "audio", muted: false, elements: audio }] : [],
});

const range = (start: number, end: number) => ({ start: at(start), end: at(end) });
const spans = (elements: TimelineElement[]) =>
	elements.map(({ startTime, duration }) => [startTime / TICKS_PER_SECOND, (startTime + duration) / TICKS_PER_SECOND]);
const footage = ({ trimStart, trimEnd }: TimelineElement) => [trimStart / TICKS_PER_SECOND, (FILE - trimEnd) / TICKS_PER_SECOND];

/** Every piece must use as much footage as its length and speed need. */
function expectFootageToFit(elements: TimelineElement[]) {
	for (const element of elements) {
		const retime = "retime" in element ? element.retime : undefined;
		const used = FILE - element.trimStart - element.trimEnd;
		expect(Math.abs(used - getSourceSpanAtClipTime({ clipTime: element.duration, retime }))).toBeLessThanOrEqual(2);
	}
}

describe("deleting the marked part", () => {
	const main = [clip({ id: "a", start: 0, length: 4 }), clip({ id: "b", start: 4, length: 4, trim: 10 }), clip({ id: "c", start: 8, length: 4 })];

	test("leaves a gap when lifting", () => {
		const { elements } = cutRange({ tracks: scene(main), range: range(2, 9), closeGap: false }).main;
		expect(spans(elements)).toEqual([[0, 2], [9, 12]]);
		expect(elements.map(footage)).toEqual([[0, 2], [1, 4]]);
	});

	test("closes the gap when extracting", () => {
		const { elements } = cutRange({ tracks: scene(main), range: range(2, 9), closeGap: true }).main;
		expect(spans(elements)).toEqual([[0, 2], [2, 5]]);
		expect(elements.map(({ id }) => id)).toEqual(["a", "c"]);
	});

	test("clips that only touch the part stay whole", () => {
		const tracks = scene(main);
		const { elements } = cutRange({ tracks, range: range(4, 8), closeGap: false }).main;
		expect(elements).toEqual([main[0], main[2]]);
		expect(elements[0]).toBe(main[0]);
	});

	test("a clip around the part becomes two, on every track at once", () => {
		const after = cutRange({ tracks: scene(main, [song(0, 12)]), range: range(5, 6), closeGap: true });
		expect(spans(after.audio[0].elements)).toEqual([[0, 5], [5, 11]]);
		expect(after.audio[0].elements.map(footage)).toEqual([[0, 5], [6, 12]]);
		expect(spans(after.main.elements)).toEqual([[0, 4], [4, 5], [5, 7], [7, 11]]);
		const ids = after.main.elements.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("a track the part doesn't reach is left alone", () => {
		const tracks = scene(main, [song(0, 1)]);
		expect(cutRange({ tracks, range: range(5, 6), closeGap: true }).audio[0]).toBe(tracks.audio[0]);
	});

	test("the whole timeline can go", () => {
		const after = cutRange({ tracks: scene(main, [song(0, 12)]), range: range(0, 12), closeGap: true });
		expect(after.main.elements).toEqual([]);
		expect(after.audio[0].elements).toEqual([]);
	});

	test("locked tracks don't change", () => {
		const tracks = scene(main, [song(0, 12)]);
		const locked = { ...tracks, audio: [{ ...tracks.audio[0], locked: true }] };
		expect(cutRange({ tracks: locked, range: range(5, 6), closeGap: true }).audio[0]).toBe(locked.audio[0]);
	});
});

describe("speed-changed clips", () => {
	test("footage follows a constant speed", () => {
		const fast = clip({ id: "fast", start: 0, length: 6, trim: 5, retime: { rate: 2 } });
		const { elements } = cutRange({ tracks: scene([fast]), range: range(2, 3), closeGap: true }).main;
		expect(spans(elements)).toEqual([[0, 2], [2, 5]]);
		expect(elements.map(footage)).toEqual([[5, 9], [11, 17]]);
	});

	test("a speed curve keeps its shape on both sides", () => {
		const curve = [
			{ at: 0, rate: 1 },
			{ at: at(4), rate: 3 },
			{ at: at(10), rate: 0.5 },
		];
		const retime: RetimeConfig = { rate: 1, curve };
		const ramped = clip({ id: "ramped", start: 1, length: 5, trim: 3, retime });
		const { elements } = cutRange({ tracks: scene([ramped]), range: range(2.5, 4), closeGap: false }).main;
		expect(spans(elements)).toEqual([[1, 2.5], [4, 6]]);
		expectFootageToFit(elements);
		const before = getSourceSpanAtClipTime({ clipTime: at(4), retime });
		const right = elements[1] as VideoElement;
		const after = right.trimStart - at(3) + getSourceSpanAtClipTime({ clipTime: at(1), retime: right.retime });
		expect(Math.abs(before - after)).toBeLessThanOrEqual(2);
	});
});

describe("what belonged to an edge", () => {
	const whole = clip({
		id: "a",
		start: 0,
		length: 10,
		transitionIn: { type: "fade" } as unknown as VideoElement["transitionIn"],
		transitionOut: { type: "fade" } as unknown as VideoElement["transitionOut"],
		params: { "audio.fadeIn": 1, "audio.fadeOut": 2, opacity: 0.5 },
	});

	test("goes with the edge, the rest stays", () => {
		const [left, right] = cutRange({ tracks: scene([whole]), range: range(4, 6), closeGap: false }).main.elements;
		expect(left.transitionIn).toEqual(whole.transitionIn);
		expect(left.transitionOut).toBeUndefined();
		expect(left.params).toEqual({ "audio.fadeIn": 1, "audio.fadeOut": 0, opacity: 0.5 });
		expect(right.transitionIn).toBeUndefined();
		expect(right.transitionOut).toEqual(whole.transitionOut);
		expect(right.params).toEqual({ "audio.fadeIn": 0, "audio.fadeOut": 2, opacity: 0.5 });
	});
});

describe("markers", () => {
	const cut = (time: number, duration?: number) =>
		cutBookmarks({ bookmarks: [{ time: at(time), ...(duration && { duration: at(duration) }) }], range: range(4, 6) });

	test("move up, go, or stay", () => {
		expect(cut(1)).toEqual([{ time: at(1) }]);
		expect(cut(4)).toEqual([]);
		expect(cut(5)).toEqual([]);
		expect(cut(6)).toEqual([{ time: at(4) }]);
		expect(cut(9, 1)).toEqual([{ time: at(7), duration: at(1) }]);
	});

	test("long ones lose what was cut", () => {
		expect(cut(3, 2)).toEqual([{ time: at(3), duration: at(1) }]);
		expect(cut(3, 5)).toEqual([{ time: at(3), duration: at(3) }]);
	});
});
