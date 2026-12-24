import { describe, expect, test } from "bun:test";
import { addEvent, describeTool, groupSteps } from "../log";
import type { ChatEntry, ChatEvent } from "../types";

function play(events: ChatEvent[], start: ChatEntry[] = [], changes = 0) {
	let next = 0;
	return events.reduce((entries, event) => addEvent({ entries, event, makeId: () => `e${++next}`, changes }), start);
}
const by = "Claude Code";
const typed: ChatEntry = { kind: "person", id: "m1", text: "Cut the silences", isWaiting: true };

describe("a conversation", () => {
	test("goes from a message through the work to an answer", () => {
		const entries = play(
			[
				{ type: "taken", by, ids: ["m1"] },
				{ type: "tool", by, id: "t1", tool: "listen" },
				{ type: "tool-done", id: "t1", ok: true },
				{ type: "tool", by, id: "t2", tool: "remove_silences" },
				{ type: "tool-done", id: "t2", ok: false, error: "No sound" },
				{ type: "say", by, text: "There is no sound here." },
				{ type: "done", by, reason: "finished" },
			],
			[typed],
		);
		expect(entries).toEqual([
			{ ...typed, isWaiting: false },
			{ kind: "work", id: "e1", steps: [{ id: "t1", tool: "listen", state: "ok", error: undefined }, { id: "t2", tool: "remove_silences", state: "failed", error: "No sound" }] },
			{ kind: "agent", id: "e2", by, text: "There is no sound here." },
		]);
	});

	test("says how much was changed, and when it was stopped", () => {
		expect(play([{ type: "done", by, reason: "finished" }], [], 3).at(-1)).toMatchObject({ kind: "result", changes: 3, isUndone: false });
		expect(play([{ type: "done", by, reason: "stopped" }]).at(-1)).toMatchObject({ kind: "result", reason: "stopped", changes: 0 });
	});

	test("only marks the messages the agent has", () => {
		const other: ChatEntry = { ...typed, id: "m2" };
		expect(play([{ type: "taken", by, ids: ["m2"] }], [typed, other])).toEqual([typed, { ...other, isWaiting: false }]);
	});
});

test("the same tool several times is one line", () => {
	const step = (id: string, tool: string, state: "ok" | "failed" | "running" = "ok") => ({ id, tool, state });
	const groups = groupSteps([step("1", "add_clip"), step("2", "add_clip"), step("3", "add_clip", "failed"), step("4", "add_clip"), step("5", "listen", "running")]);
	expect(groups.map(({ label, count, state }) => [label, count, state])).toEqual([
		["Added a clip", 2, "ok"],
		["Added a clip", 1, "failed"],
		["Added a clip", 1, "ok"],
		["Listening", 1, "running"],
	]);
});

test("a tool without words of its own is still readable", () => {
	expect(describeTool({ tool: "duck_music", isRunning: false })).toBe("Duck music");
});
