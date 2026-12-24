import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { EditorCore } from "@/core";
import { markRange } from "@/range/actions";
import { at, emptyTracks, openProject, seconds } from "@/range/__tests__/open-project";
import { TracksSnapshotCommand } from "@/commands";
import { setLooping, shuttleBackward, shuttleForward, shuttleStop, stepFrames } from "../actions";
import { shuttleKeys } from "../shuttle-keys";

const title = (length: number) => ({
	...emptyTracks,
	overlay: [
		{
			id: "titles",
			name: "Text",
			type: "text" as const,
			hidden: false,
			elements: [{ id: "a", type: "text" as const, name: "a", startTime: at(0), duration: at(length), trimStart: at(0), trimEnd: at(0), params: {} }],
		},
	],
});

let editor: EditorCore;
let now = 0;
let nextFrame: (() => void) | null = null;
const clock = spyOn(performance, "now");
const screen = { request: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame };

/** Lets time pass, as one late screen update. */
function wait(time: number) {
	now += time * 1000;
	const run = nextFrame;
	nextFrame = null;
	run?.();
	return seconds(editor.playback.getCurrentTime());
}

beforeEach(() => {
	now = 0;
	clock.mockImplementation(() => now);
	globalThis.requestAnimationFrame = (callback) => {
		nextFrame = () => callback(now);
		return 1;
	};
	globalThis.cancelAnimationFrame = () => {
		nextFrame = null;
	};
	editor = openProject({ tracks: title(20) });
});
// The other tests need the real ones back.
afterAll(() => {
	editor.playback.pause();
	clock.mockRestore();
	globalThis.requestAnimationFrame = screen.request;
	globalThis.cancelAnimationFrame = screen.cancel;
});

describe("playing", () => {
	test("keeps to the clock even when the screen is late", () => {
		editor.playback.play();
		expect(wait(1)).toBe(1);
		expect(wait(5)).toBe(6);
		expect(editor.playback.getSpeed()).toBe(1);
	});

	test("stops at the end, and starts over from there", () => {
		editor.playback.seek({ time: at(19) });
		editor.playback.play();
		expect(wait(3)).toBe(20);
		expect(editor.playback.getIsPlaying()).toBe(false);
		editor.playback.toggle();
		expect(wait(1)).toBe(1);
	});

	test("stops when the timeline gets shorter than where it is", () => {
		editor.playback.seek({ time: at(10) });
		editor.playback.play();
		const before = editor.scenes.getActiveScene().tracks;
		editor.command.execute({ command: new TracksSnapshotCommand({ before, after: title(5) }) });
		expect(editor.playback.getIsPlaying()).toBe(false);
		expect(seconds(editor.playback.getCurrentTime())).toBe(5);
	});
});

describe("looping", () => {
	test("repeats the marked part and tells listeners about each jump", () => {
		const jumps: number[] = [];
		markRange({ editor, start: at(4), end: at(6) });
		setLooping({ editor, isLooping: true });
		editor.playback.onSeek((time) => jumps.push(seconds(time)));
		editor.playback.play();
		expect(jumps).toEqual([4]);
		expect(wait(1.5)).toBe(5.5);
		expect(wait(1)).toBe(4.5);
		expect(wait(1)).toBe(5.5);
		expect(jumps).toEqual([4, 4.5]);
	});

	test("repeats everything when nothing is marked", () => {
		setLooping({ editor, isLooping: true });
		editor.playback.seek({ time: at(19) });
		editor.playback.play();
		expect(wait(2)).toBe(1);
		expect(editor.playback.getIsPlaying()).toBe(true);
	});

	test("goes on when the timeline gets shorter", () => {
		setLooping({ editor, isLooping: true });
		editor.playback.seek({ time: at(10) });
		editor.playback.play();
		const before = editor.scenes.getActiveScene().tracks;
		editor.command.execute({ command: new TracksSnapshotCommand({ before, after: title(5) }) });
		expect(editor.playback.getIsPlaying()).toBe(true);
		expect(wait(1)).toBe(1);
	});
});

describe("J, K and L", () => {
	test("L goes faster, J turns around, K stops", () => {
		shuttleForward({ editor });
		shuttleForward({ editor });
		expect(editor.playback.getSpeed()).toBe(2);
		expect(wait(2)).toBe(4);
		shuttleForward({ editor });
		expect(wait(1)).toBe(8);
		shuttleBackward({ editor });
		expect(wait(1)).toBe(7);
		shuttleBackward({ editor });
		expect(wait(1)).toBe(5);
		shuttleStop({ editor });
		expect(wait(1)).toBe(5);
		shuttleForward({ editor });
		expect(editor.playback.getSpeed()).toBe(1);
	});

	test("play and pause are at normal speed again afterwards", () => {
		shuttleForward({ editor });
		shuttleForward({ editor });
		editor.playback.toggle();
		editor.playback.toggle();
		expect(wait(1)).toBe(1);
	});

	test("backwards stops at the start, and can start at the end", () => {
		editor.playback.seek({ time: at(20) });
		shuttleBackward({ editor });
		expect(wait(15)).toBe(5);
		expect(wait(15)).toBe(0);
		expect(editor.playback.getIsPlaying()).toBe(false);
	});

	test("one frame at a time stays on the timeline", () => {
		stepFrames({ editor, frames: -1 });
		expect(editor.playback.getCurrentTime()).toBe(at(0));
		stepFrames({ editor, frames: 3 });
		expect(editor.playback.getCurrentTime()).toBe(at(0.1));
	});
});

describe("held keys", () => {
	const keyboard = new EventTarget();
	const press = (code: string, action: () => void, repeat = false) => {
		keyboard.dispatchEvent(Object.assign(new Event("keydown"), { code, repeat }));
		action();
	};
	const release = (code: string) => keyboard.dispatchEvent(Object.assign(new Event("keyup"), { code }));
	const forward = () => shuttleForward({ editor });
	const back = () => shuttleBackward({ editor });
	const stop = () => shuttleStop({ editor });
	let detach: () => void;
	beforeEach(() => {
		detach = shuttleKeys.attach(keyboard);
	});
	afterEach(() => detach());

	test("holding L does not race to full speed", () => {
		press("KeyL", forward);
		press("KeyL", forward, true);
		press("KeyL", forward, true);
		expect(editor.playback.getSpeed()).toBe(1);
		press("KeyL", forward);
		expect(editor.playback.getSpeed()).toBe(2);
	});

	test("with K down, L and J go one frame at a time", () => {
		press("KeyK", stop);
		press("KeyK", stop, true);
		press("KeyL", forward);
		press("KeyL", forward, true);
		expect(editor.playback.getCurrentTime()).toBe(at(2 / 30));
		press("KeyJ", back);
		expect(editor.playback.getCurrentTime()).toBe(at(1 / 30));
		expect(editor.playback.getIsPlaying()).toBe(false);
		release("KeyK");
		press("KeyL", forward);
		expect(editor.playback.getIsPlaying()).toBe(true);
	});

	test("letting go is not missed when the window loses the keyboard", () => {
		press("KeyK", stop);
		keyboard.dispatchEvent(new Event("blur"));
		press("KeyL", forward);
		expect(editor.playback.getIsPlaying()).toBe(true);
	});

	test("a click is never taken for a held key", async () => {
		press("KeyM", () => {}, true);
		await new Promise((done) => setTimeout(done, 5));
		forward();
		expect(editor.playback.getIsPlaying()).toBe(true);
	});
});
