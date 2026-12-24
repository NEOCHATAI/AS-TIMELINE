// The chat in the editor window, edits in one go, and earlier versions, with a
// scripted agent in place of a real one.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { shellRoot, start } from "./harness.mjs";

const { window, callTool, step, finish, shot } = await start("assistant");
const agent = { id: "claude", name: "Claude Code" };
const as = (tool, args) => callTool(tool, args, agent);
const cli = (...args) => promisify(execFile)(process.execPath, [path.join(shellRoot, "agent/cli.mjs"), ...args], { env: process.env });

const panel = window.getByTestId("assistant");
const box = panel.getByRole("textbox", { name: "Message to the agent" });
const clipsOf = ({ tracks }) => tracks.flatMap(({ clips }) => clips);
const type = async (text) => {
	await box.fill(text);
	await box.press("Enter");
};

await callTool("create_project", { name: "Assistant", width: 640, height: 360 });
await window.getByTestId("agent-pill").waitFor();

await step("the chat explains how to connect when nobody listens", async () => {
	await window.keyboard.press("Alt+a");
	await panel.getByTestId("agent-prompt").waitFor();
	assert.match(await panel.getByTestId("agent-prompt").textContent(), /connect\. Then listen to the chat/);
	await shot("01-connect");
});

let first;
await step("a message typed before an agent listens waits for it, with what is selected", async () => {
	const clip = await callTool("add_text", { text: "Hello", start: 0, duration: 4 });
	await callTool("select_clips", { elementIds: [clip.id] });
	await callTool("set_playhead", { time: 1.5 });
	await type("Make this red\nand add two more");
	await panel.getByText("Waiting for the agent").waitFor();
	first = await as("wait_for_message", { seconds: 30 });
	assert.equal(first.message, "Make this red\nand add two more");
	assert.equal(first.editor.playhead, 1.5);
	assert.deepEqual(first.editor.selected.map(({ id, type }) => [id, type]), [[clip.id, "text"]]);
	await panel.getByText("Claude Code is working").first().waitFor();
	assert.equal(await panel.getByText("Waiting for the agent").count(), 0);
});

await step("edits in one go show in the chat, and the answer can be undone as a whole", async () => {
	const { results } = await as("edit_many", {
		steps: [
			{ tool: "update_clip", args: { elementId: first.editor.selected[0].id, color: "#ff0000" } },
			{ tool: "add_text", args: { text: "Two", start: 4, duration: 2 } },
			{ tool: "add_text", args: { text: "Three", start: 6, duration: 2 } },
			{ tool: "update_clip", args: { elementId: "$3.id", x: 120 } },
		],
	});
	assert.equal(results.length, 4);
	assert.equal(results[3].x, 120);
	await as("add_text", { text: "Four", start: 8, duration: 2 });
	await as("say", { text: "It's **red** now, with three more:\n\n- Two\n- Three\n- Four", done: true });
	await panel.getByText("Made several edits").waitFor();
	assert.equal(await panel.locator(".agent-text strong").textContent(), "red");
	assert.equal(await panel.locator(".agent-text li").count(), 3);
	await shot("02-answer");
	assert.equal(clipsOf(await callTool("get_timeline")).length, 4);
	await panel.getByRole("button", { name: "Undo all of it" }).click();
	await panel.getByText("Changes undone").waitFor();
	const [clip, ...others] = clipsOf(await callTool("get_timeline"));
	assert.equal(others.length, 0);
	assert.notEqual(clip.color, "#ff0000");
});

await step("a batch is one undo step, and nothing stays of one that fails", async () => {
	const count = async () => clipsOf(await callTool("get_timeline")).length;
	const add = (text, start) => ({ tool: "add_text", args: { text, start, duration: 1 } });
	await callTool("edit_many", { steps: [add("a", 10), add("b", 11), add("c", 12)] });
	assert.equal(await count(), 4);
	await window.keyboard.press("Escape");
	await callTool("undo");
	assert.equal(await count(), 1);
	await assert.rejects(callTool("edit_many", { steps: [add("a", 10), { tool: "delete_clips", args: { elementIds: ["nothing"] } }] }), /Step 2 \(delete_clips\).*All steps were taken back/);
	assert.equal(await count(), 1);
	await assert.rejects(callTool("edit_many", { steps: [add("a", 10), { tool: "add_text", args: { start: 3 } }] }), /Step 2 \(add_text\) is missing "text"/);
	await assert.rejects(callTool("edit_many", { steps: [{ tool: "export_video", args: {} }] }), /can't be part of edit_many/);
	assert.equal(await count(), 1);
});

await step("something typed during the work reaches the agent with its next result", async () => {
	const heard = as("wait_for_message", { seconds: 30 });
	await panel.getByText("Claude Code is listening").waitFor();
	await type("Add a title");
	await heard;
	await type("In blue please");
	await panel.getByText("Waiting for the agent").waitFor();
	const { fromThePerson } = await as("get_timeline");
	assert.equal(fromThePerson.message, "In blue please");
	await as("say", { text: "Done.", done: true });
});

await step("Stop holds the agent back until it listens again", async () => {
	const heard = as("wait_for_message", { seconds: 30 });
	await panel.getByText("Claude Code is listening").waitFor();
	await type("Delete everything");
	await heard;
	await panel.getByRole("button", { name: "Stop the agent" }).click();
	await panel.getByText("Stopped").waitFor();
	await assert.rejects(as("add_text", { text: "No", start: 0 }), /pressed Stop/);
	void as("wait_for_message", { seconds: 2 }).catch(() => {});
	await panel.getByText("Claude Code is listening").waitFor();
	await as("get_timeline");
});

await step("the command line can listen and answer", async () => {
	await panel.getByText("No agent is listening").waitFor({ timeout: 10_000 });
	const waiting = cli("wait", "30");
	await panel.getByText(/ is listening/).waitFor();
	await type("What do you see?");
	assert.equal(JSON.parse((await waiting).stdout).message, "What do you see?");
	await cli("say", "One text clip.", "--done");
	await panel.getByText("One text clip.").waitFor();
});

await step("earlier versions can be kept and gone back to, and that can be undone", async () => {
	const texts = async () => clipsOf(await callTool("get_timeline")).map(({ text }) => text).sort();
	const before = await texts();
	const { versionId } = await callTool("keep_version", { name: "One clip" });
	await callTool("add_text", { text: "Later", start: 20, duration: 2 });
	const listed = await callTool("list_versions");
	assert.ok(listed.some((version) => version.versionId === versionId && version.what === "One clip"));

	await window.getByRole("button", { name: "Project menu" }).click();
	await window.getByRole("menuitem", { name: "Earlier versions…" }).click();
	const row = window.getByTestId("versions").getByRole("listitem").filter({ hasText: "One clip" });
	await shot("03-versions");
	await row.getByRole("button", { name: "Go back" }).click();
	await window.getByText("You're back at the earlier version").waitFor();
	assert.deepEqual(await texts(), before);
	await callTool("undo");
	assert.deepEqual(await texts(), [...before, "Later"].sort());
	await callTool("restore_version", { versionId });
	assert.deepEqual(await texts(), before);
	assert.ok((await callTool("list_versions")).some(({ what }) => what === "Before going back"));
});

await step("the chat closes with its shortcut and remembers the conversation", async () => {
	await window.locator("header.titlebar").click({ position: { x: 500, y: 4 } });
	await window.keyboard.press("Alt+a");
	await panel.waitFor({ state: "detached" });
	await window.getByTestId("agent-pill").click();
	await panel.getByText("One text clip.").waitFor();
	await shot("04-conversation");
});

await finish();
