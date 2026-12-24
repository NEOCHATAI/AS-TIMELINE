// The chat between the window and the agents.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createChat } from "../src/chat.mjs";

const MINUTE = 60_000;

function setUp() {
	const events = [];
	const clock = { at: 1_000_000 };
	const chat = createChat({ send: (event) => events.push(event), now: () => clock.at });
	const types = () => events.map(({ type, reason }) => (reason ? `${type}:${reason}` : type));
	return { chat, events, clock, types };
}
const context = { playhead: 3 };

test("a message reaches the agent that is listening, with what is on screen", async () => {
	const { chat, types } = setUp();
	const heard = chat.wait({ name: "Claude Code", seconds: 60 });
	assert.deepEqual(chat.getState(), { listening: ["Claude Code"], working: null });
	chat.write({ text: "Cut the silences", context });
	const { message, editor, note } = await heard;
	assert.equal(message, "Cut the silences");
	assert.deepEqual(editor, context);
	assert.match(note, /typed by the person/);
	assert.deepEqual(chat.getState(), { listening: [], working: "Claude Code" });
	assert.deepEqual(types(), ["taken"]);
});

test("messages typed before anyone listens wait, and come together", async () => {
	const { chat } = setUp();
	chat.write({ text: "One", context });
	const { id } = chat.write({ text: "Never mind this", context });
	chat.write({ text: "Two", context });
	assert.equal(chat.withdraw(id), true);
	assert.equal((await chat.wait({ name: "Codex", seconds: 60 })).message, "One\n\nTwo");
	assert.equal(chat.withdraw(id), false);
});

test("one agent works at a time, and the next message goes to it", async () => {
	const { chat, types } = setUp();
	const first = chat.wait({ name: "Claude Code", seconds: 60 });
	let second = null;
	void chat.wait({ name: "Codex", seconds: 60 }).then((result) => (second = result));
	chat.write({ text: "Add a title", context });
	await first;
	chat.write({ text: "In red", context });
	await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal(second, null);
	const result = await chat.follow({ name: "Claude Code", tool: "add_title", run: async () => ({ id: "t" }) });
	assert.equal(result.id, "t");
	assert.equal(result.fromThePerson.message, "In red");
	assert.equal(chat.getState().working, "Claude Code");
	assert.deepEqual(types(), ["taken", "tool", "tool-done", "taken"]);
	chat.close();
});

test("saying it is done ends the turn once; so does listening again", async () => {
	const { chat, types } = setUp();
	const heard = chat.wait({ name: "Codex", seconds: 60 });
	chat.write({ text: "Hi", context });
	await heard;
	chat.say({ name: "Codex", text: "Looking" });
	chat.say({ name: "Codex", text: "Finished", done: true });
	const again = chat.wait({ name: "Codex", seconds: 60 });
	chat.write({ text: "More", context });
	await again;
	void chat.wait({ name: "Codex", seconds: 60 });
	assert.deepEqual(types(), ["taken", "say", "say", "done:finished", "taken", "done:finished"]);
	chat.close();
});

test("Stop keeps the agent from going on until it listens again", async () => {
	const { chat, clock, types } = setUp();
	const heard = chat.wait({ name: "Claude Code", seconds: 60 });
	chat.write({ text: "Hi", context });
	await heard;
	chat.stop();
	let ran = 0;
	const edit = () => chat.follow({ name: "Claude Code", tool: "add_text", run: async () => ++ran });
	await assert.rejects(edit(), /pressed Stop/);
	assert.throws(() => chat.say({ name: "Claude Code", text: "But" }), /pressed Stop/);
	// Another agent, or a person using the tools themselves, isn't held back.
	await chat.follow({ name: "Codex", tool: "add_text", run: async () => ++ran });
	assert.equal(ran, 1);
	const again = chat.wait({ name: "Claude Code", seconds: 60 });
	chat.write({ text: "Now this", context });
	await again;
	await edit();
	assert.equal(ran, 2);
	chat.stop();
	clock.at += 3 * MINUTE;
	await edit();
	assert.equal(ran, 3);
	assert.deepEqual(types().filter((type) => type.startsWith("done")), ["done:stopped", "done:stopped"]);
});

test("an agent that closed while listening gets no message", async () => {
	const { chat } = setUp();
	let gone;
	void chat.wait({ name: "Claude Code", seconds: 60, onGone: (leave) => (gone = leave) });
	gone();
	assert.deepEqual(chat.getState().listening, []);
	chat.write({ text: "Hello?", context });
	assert.equal((await chat.wait({ name: "Codex", seconds: 60 })).message, "Hello?");
});

test("an agent that closes while working ends its turn", async () => {
	const { chat, types } = setUp();
	const heard = chat.wait({ name: "Codex", seconds: 60 });
	chat.write({ text: "Hi", context });
	await heard;
	chat.leave("Claude Code");
	assert.equal(chat.getState().working, "Codex");
	chat.leave("Codex");
	assert.deepEqual(types(), ["taken", "done:left"]);
});

test("without messages it says to listen again, and after an hour to stop", async () => {
	const { chat, clock } = setUp();
	const first = await chat.wait({ name: "Codex", seconds: 0.01 });
	assert.equal(first.message, null);
	assert.match(first.note, /again to keep listening/);
	clock.at += 61 * MINUTE;
	assert.match((await chat.wait({ name: "Codex", seconds: 0.01 })).note, /Stop listening/);
	assert.match((await chat.wait({ name: "Codex", seconds: 0.01 })).note, /again to keep listening/);
});

test("a tool that fails is shown as failed and still tells the agent why", async () => {
	const { chat, events } = setUp();
	const heard = chat.wait({ name: "Codex", seconds: 60 });
	chat.write({ text: "Hi", context });
	await heard;
	await assert.rejects(
		chat.follow({ name: "Codex", tool: "split_clip", run: async () => Promise.reject(new Error("No clip with id 5.")) }),
		/No clip with id 5/,
	);
	assert.deepEqual(events.at(-1), { type: "tool-done", id: events.at(-2).id, ok: false, error: "No clip with id 5." });
	chat.close();
});
