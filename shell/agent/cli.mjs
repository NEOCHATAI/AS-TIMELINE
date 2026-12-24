#!/usr/bin/env node
// Command line access to the same tools, for agents and scripts without MCP.
//
//   node cli.mjs tools
//   node cli.mjs call get_timeline
//   node cli.mjs call add_text "{\"text\":\"Hi\",\"start\":0}"
//   node cli.mjs call add_clip @args.json
//   node cli.mjs call capture_frame --out frame.png
//   node cli.mjs watch 0 10
//   node cli.mjs listen 0 10
//   node cli.mjs wait 3600            wait for what the person types in the editor
//   node cli.mjs say "Done" --done    answer there
//   node cli.mjs connect              how an agent sets itself up

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { callTool } from "./client.mjs";
import { callingAgent, guide, register } from "./connect.mjs";
import { tools } from "./manifest.mjs";

/** One readable block per tool: what it does and what it takes. */
function describe({ name, description, inputSchema }) {
	const required = new Set(inputSchema.required ?? []);
	const args = Object.entries(inputSchema.properties ?? {}).map(([key, value]) => {
		const kind = value.enum ? value.enum.join("|") : (value.type ?? "any");
		return `    ${key}${required.has(key) ? "" : "?"}: ${kind}${value.description ? `  ${value.description}` : ""}`;
	});
	return [`${name}: ${description}`, ...args].join("\n");
}

function parseArgs(raw) {
	if (!raw) return {};
	return JSON.parse(raw.startsWith("@") ? readFileSync(raw.slice(1), "utf8") : raw);
}

const [command, ...rest] = process.argv.slice(2);
const outAt = rest.indexOf("--out");
const outFile = outAt >= 0 ? rest.splice(outAt, 2)[1] : null;
const client = callingAgent() ?? { id: "cli", name: "Command line" };

/** Saves pictures and sound beside each other and says where. */
function saveMedia(name, result) {
	const { base64, mimeType, media = [], ...details } = result ?? {};
	const items = base64 ? [{ base64, mimeType }, ...media] : media;
	if (items.length === 0) return result;
	const dir = path.join(os.tmpdir(), "as-timeline-agent");
	mkdirSync(dir, { recursive: true });
	const stamp = Date.now().toString(36);
	const files = items.map((item, index) => {
		const ending = { "image/png": "png", "image/jpeg": "jpg", "audio/wav": "wav" }[item.mimeType] ?? "bin";
		const file = index === 0 && outFile ? path.resolve(outFile) : path.join(dir, `${name}-${stamp}-${index + 1}.${ending}`);
		writeFileSync(file, Buffer.from(item.base64, "base64"));
		return file;
	});
	return { files, ...details };
}

const call = async (name, args) => console.log(JSON.stringify(saveMedia(name, await callTool(name, args, client)), null, 2));

try {
	if (command === "tools") {
		if (rest[0] === "--json") console.log(JSON.stringify(tools, null, 2));
		else for (const tool of tools) console.log(describe(tool));
	} else if (command === "call" && rest[0]) {
		await call(rest[0], parseArgs(rest[1]));
	} else if (command === "watch" || command === "listen") {
		await call(command === "watch" ? "watch_video" : "listen", { start: Number(rest[0] ?? 0), ...(rest[1] ? { end: Number(rest[1]) } : {}) });
	} else if (command === "wait") {
		await call("wait_for_message", { seconds: Number(rest[0] ?? 100) });
	} else if (command === "say" && rest[0]) {
		await call("say", { text: rest.filter((word) => word !== "--done").join(" "), done: rest.includes("--done") });
	} else if (command === "connect") {
		if (rest[0]) console.log(register(rest[0]));
		else console.log(guide());
	} else {
		console.error("Usage: tools | call <tool> [json|@file] [--out file] | watch <start> <end> | listen <start> <end> | wait [seconds] | say <text> [--done] | connect [claude|codex]");
		process.exitCode = 2;
	}
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
