import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { tools } from "../agent/manifest.mjs";
import { describeWorkflow, getWorkflow, workflows } from "../agent/workflows.mjs";

test("workflows only name tools that exist", () => {
	const known = new Set(tools.map(({ name }) => name));
	for (const { name, steps } of workflows) {
		const named = steps.flatMap((step) => [...step.matchAll(/`([^`]+)`/g)].map(([, tool]) => tool));
		assert.ok(named.length > 0, name);
		for (const tool of named) assert.ok(known.has(tool), `${name} names ${tool}`);
	}
	const offered = tools.find(({ name }) => name === "get_workflow").inputSchema.properties.name.enum;
	assert.deepEqual(offered, workflows.map(({ name }) => name));
});

test("a workflow comes with the wish of the person", () => {
	const text = describeWorkflow(workflows[0], "  30 seconds, no music ");
	assert.match(text, /asked for: 30 seconds, no music\n1\. /);
	assert.doesNotMatch(describeWorkflow(workflows[0]), /asked for/);
	assert.equal(getWorkflow().workflows.length, workflows.length);
	assert.match(getWorkflow("review").steps, /Change nothing/);
	assert.throws(() => getWorkflow("nope"), /rough-cut/);
});

test("agents find tools and workflows on the server", async () => {
	const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../agent/mcp-server.mjs");
	const env = { ...process.env, AS_TIMELINE_DATA: path.join(path.dirname(server), "no-app-here"), AS_TIMELINE_NO_LAUNCH: "1" };
	const child = spawn(process.execPath, [server], { env, stdio: ["pipe", "pipe", "ignore"] });
	const answers = new Map();
	createInterface({ input: child.stdout }).on("line", (line) => {
		const { id, result, error } = JSON.parse(line);
		answers.get(id)?.(error ?? result);
	});
	const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
	let last = 0;
	const ask = (method, params = {}) =>
		new Promise((resolve) => {
			answers.set(++last, resolve);
			send({ id: last, method, params });
		});
	try {
		const { instructions } = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
		assert.match(instructions, /get_workflow/);
		send({ method: "notifications/initialized" });
		assert.equal((await ask("tools/list")).tools.length, tools.length);
		const { prompts } = await ask("prompts/list");
		assert.deepEqual(prompts.map(({ name }) => name), workflows.map(({ name }) => name));
		assert.deepEqual(prompts[0].arguments.map(({ name, required }) => [name, Boolean(required)]), [["wish", false]]);
		const { messages } = await ask("prompts/get", { name: "rough-cut", arguments: { wish: "my holiday" } });
		assert.match(messages[0].content.text, /my holiday/);
		assert.match((await ask("prompts/get", { name: "review" })).messages[0].content.text, /Change nothing/);
	} finally {
		child.kill();
	}
});
