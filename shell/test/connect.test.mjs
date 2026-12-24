// Setting an agent up edits that agent's own settings file, so nothing else in
// it may change. Runs the real command against a throwaway home folder.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { callingAgent } from "../agent/connect.mjs";

const shell = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = path.resolve(shell, "../../.cache");
mkdirSync(base, { recursive: true });
const home = mkdtempSync(path.join(base, "connect-test-"));
after(() => rmSync(home, { recursive: true, force: true }));

const run = (...args) => {
	const env = { ...process.env, HOME: home, USERPROFILE: home, AS_TIMELINE_DATA: path.join(home, "data") };
	delete env.CODEX_HOME;
	return execFileSync(process.execPath, [path.join(shell, "agent/cli.mjs"), ...args], { env, encoding: "utf8" });
};

test("Claude Code: adds one server and keeps everything else", () => {
	const file = path.join(home, ".claude.json");
	const before = { theme: "dark", mcpServers: { other: { command: "x" } }, projects: { a: { b: [1, 2] } } };
	writeFileSync(file, JSON.stringify(before));
	run("connect", "claude");
	run("connect", "claude");
	const { mcpServers, ...rest } = JSON.parse(readFileSync(file, "utf8"));
	assert.deepEqual(rest, { theme: "dark", projects: before.projects });
	assert.deepEqual(Object.keys(mcpServers), ["other", "as-timeline"]);
	assert.equal(mcpServers["as-timeline"].env.AS_TIMELINE_DATA, path.join(home, "data"));
});

test("Claude Code: a settings file that can't be read is left alone", () => {
	const file = path.join(home, ".claude.json");
	writeFileSync(file, "{ not json");
	assert.throws(() => run("connect", "claude"));
	assert.equal(readFileSync(file, "utf8"), "{ not json");
});

test("Codex: replaces only its own tables", () => {
	const file = path.join(home, ".codex/config.toml");
	mkdirSync(path.dirname(file), { recursive: true });
	const before = '# mine\nmodel = "gpt"\n\n[mcp_servers.other]\ncommand = "x"\n\n[tools]\nweb = true';
	writeFileSync(file, before);
	run("connect", "codex");
	const once = readFileSync(file, "utf8");
	run("connect", "codex");
	assert.equal(readFileSync(file, "utf8"), once);
	assert.ok(once.startsWith(before));
	assert.equal(once.match(/\[mcp_servers\.as-timeline\]/g).length, 1);
	assert.equal(readFileSync(`${file}.before-as-timeline`, "utf8"), once);
});

test("the guide gives a command that exists and never registers by itself", () => {
	const text = run("connect");
	assert.match(text, /USE IT NOW/);
	assert.match(text, /watch 0 10/);
	assert.match(text, /listen 0 10/);
});

test("recognises who is asking", () => {
	assert.equal(callingAgent({ CLAUDECODE: "1" })?.id, "claude");
	assert.equal(callingAgent({ CODEX_SANDBOX: "1" })?.id, "codex");
	assert.equal(callingAgent({ CODEX_HOME: "/x", PATH: "/bin" }), null);
});
