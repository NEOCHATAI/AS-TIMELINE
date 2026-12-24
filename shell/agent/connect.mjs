// "Connect yourself": tells an agent how to use the editor right now, in the
// chat it is already in, and registers the MCP server so later chats have the
// tools built in.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveDataDir } from "../src/config.mjs";
import { launcherPath, runScript } from "./launch.mjs";

export const SERVER_NAME = "as-timeline";

const claudeConfig = () => path.join(os.homedir(), ".claude.json");
const codexConfig = () => path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex"), "config.toml");

export function serverDefinition() {
	const { command, args, env } = runScript("mcp-server.mjs");
	return { command, args, env: { ...env, AS_TIMELINE_DATA: resolveDataDir() } };
}

const readText = (file) => {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return null;
	}
};

/** Replaces a settings file in one step, keeping the previous one beside it. */
function replaceFile(file, text) {
	mkdirSync(path.dirname(file), { recursive: true });
	if (existsSync(file)) copyFileSync(file, `${file}.before-as-timeline`);
	const temporary = `${file}.as-timeline-${process.pid}`;
	writeFileSync(temporary, text);
	renameSync(temporary, file);
}

const onPath = (name) =>
	(process.env.PATH ?? "")
		.split(path.delimiter)
		.some((dir) => dir && (process.platform === "win32" ? [".exe", ".cmd"] : [""]).some((ending) => existsSync(path.join(dir, name + ending))));

/** Which agents this computer has, and which already know about the editor. */
export function detectAgents() {
	const home = os.homedir();
	const claude = readText(claudeConfig());
	const codex = readText(codexConfig());
	return [
		{
			id: "claude",
			name: "Claude Code",
			isInstalled: onPath("claude") || claude !== null || existsSync(path.join(home, ".claude")),
			isRegistered: Boolean(claude?.includes(`"${SERVER_NAME}"`)),
		},
		{
			id: "codex",
			name: "Codex",
			isInstalled: onPath("codex") || existsSync(path.dirname(codexConfig())),
			isRegistered: Boolean(codex?.includes(`mcp_servers.${SERVER_NAME}`)),
		},
	];
}

function registerClaude() {
	const file = claudeConfig();
	const text = readText(file);
	const config = text ? JSON.parse(text) : {};
	config.mcpServers = { ...config.mcpServers, [SERVER_NAME]: { type: "stdio", ...serverDefinition() } };
	replaceFile(file, `${JSON.stringify(config, null, 2)}\n`);
	return file;
}

const toml = (value) => JSON.stringify(value);

function registerCodex() {
	const file = codexConfig();
	const text = readText(file) ?? "";
	const { command, args, env } = serverDefinition();
	const block = [
		`[mcp_servers.${SERVER_NAME}]`,
		`command = ${toml(command)}`,
		`args = [${args.map(toml).join(", ")}]`,
		"tool_timeout_sec = 600",
		"",
		`[mcp_servers.${SERVER_NAME}.env]`,
		...Object.entries(env).map(([key, value]) => `${key} = ${toml(value)}`),
		"",
	].join("\n");
	// Drop our own earlier tables, wherever they are; everything else is kept as is.
	const kept = [];
	let isOurs = false;
	for (const line of text.split(/\r?\n/)) {
		const table = /^\s*\[+\s*([^\]]+?)\s*\]+/.exec(line)?.[1]?.replaceAll('"', "");
		if (table) isOurs = table === `mcp_servers.${SERVER_NAME}` || table.startsWith(`mcp_servers.${SERVER_NAME}.`);
		if (!isOurs) kept.push(line);
	}
	const before = kept.join("\n").trimEnd();
	replaceFile(file, `${before}${before ? "\n\n" : ""}${block}`);
	return file;
}

/** The agent running this command, judging by what it leaves in the environment. */
export function callingAgent(env = process.env) {
	const keys = Object.keys(env);
	if (env.CLAUDECODE || keys.some((key) => key.startsWith("CLAUDE_CODE_"))) return { id: "claude", name: "Claude Code" };
	if (keys.some((key) => key.startsWith("CODEX_") && key !== "CODEX_HOME")) return { id: "codex", name: "Codex" };
	if (keys.some((key) => key.startsWith("CURSOR_"))) return { id: "cursor", name: "Cursor" };
	if (keys.some((key) => key.startsWith("GEMINI_CLI"))) return { id: "gemini", name: "Gemini CLI" };
	return null;
}

const mcpJson = () => JSON.stringify({ mcpServers: { [SERVER_NAME]: serverDefinition() } }, null, 2);

const quoted = (text) => (/\s/.test(text) ? `"${text}"` : text);

export function register(id) {
	if (id === "claude") return `Registered in ${registerClaude()}. New Claude Code chats have the tools built in.`;
	if (id === "codex") return `Registered in ${registerCodex()}. New Codex chats have the tools built in.`;
	throw new Error(`Only claude and codex can be set up automatically. For "${id}", add this in its MCP settings:\n${mcpJson()}`);
}

export function guide() {
	const run = quoted(launcherPath());
	const caller = callingAgent();
	const lines = [
		"AS: TIMELINE is a video editor running on this computer. You can edit in it live: the person sees every change on their timeline and can undo it.",
		"",
		"USE IT NOW, in this chat, with this command:",
		`  ${run} tools                      list every tool with its arguments`,
		`  ${run} call get_status            is it running, what is open`,
		`  ${run} call get_timeline          every clip with its id and times`,
		`  ${run} call <tool> '<json>'       run a tool (or @file.json for long arguments)`,
		`  ${run} watch 0 10                 see seconds 0-10 as one picture of timed frames`,
		`  ${run} listen 0 10                hear seconds 0-10: levels, beats, silences, a spectrogram, and a WAV`,
		"Pictures and sound are saved to files and the paths are printed: open the pictures to look at them.",
		`  ${run} call edit_many @steps.json  many edits in one go and one undo step: use this whenever you know several edits`,
		"",
		"WHOLE JOBS: there are recipes that say how an editor does a first cut, cleans up speech, finds highlights, cuts to music, adds captions, matches colours or makes a vertical version with these tools:",
		`  ${run} call get_workflow             what there is`,
		`  ${run} call get_workflow '{"name":"rough-cut"}'`,
		"",
		"LISTEN TO THE EDITOR'S CHAT: the person can type to you inside the editor. When they asked you to listen:",
		`  ${run} wait 3600                 ends when they type something, and prints it`,
		`  ${run} say "Done, three cuts." --done   answers there`,
		"If your shell can run a command in the background and tell you when it ends, run wait that way: it costs nothing while nobody types. Otherwise give it as many seconds as your shell allows and repeat. After each message: do it, answer with say --done, and wait again. If a command says that the person pressed Stop, stop.",
		"",
		"HOW TO WORK: read get_timeline first. Look (watch) and listen before cutting, and again after. All times are seconds. Ask before replacing the person's edit or exporting over a file.",
		"",
	];
	if (caller?.id === "claude" || caller?.id === "codex") {
		lines.push(
			`BUILT-IN TOOLS FOR LATER CHATS: you look like ${caller.name}. To have these as native tools (MCP) from the next chat on, run:`,
			`  ${run} connect ${caller.id}`,
			"This adds one entry to that app's own settings file and keeps a copy of the old file. Tell the person before you do it.",
		);
	} else {
		lines.push(
			"BUILT-IN TOOLS (MCP): add this server in your MCP settings:",
			mcpJson(),
			`Claude Code and Codex can be set up with: ${run} connect claude   or   ${run} connect codex`,
		);
	}
	return lines.join("\n");
}

/** Smoke test for the setup: does the MCP server start and answer? */
export function testServer() {
	const { command, args, env } = serverDefinition();
	const hello = JSON.stringify({
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "self-test", version: "1" } },
	});
	const run = spawnSync(command, args, { env: { ...process.env, ...env, AS_TIMELINE_NO_LAUNCH: "1" }, input: `${hello}\n`, timeout: 15_000, encoding: "utf8" });
	return run.stdout.includes('"serverInfo"');
}
