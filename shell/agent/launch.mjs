// How an agent starts our MCP server and command line on this computer. The
// installed app carries its own Node, so people don't need to install one.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveDataDir } from "../src/config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

/** The packaged app has ready-to-run copies outside its archive, in agent/run. */
function findScript(script) {
	const packed = path.join(here, "run", script).replace(/app\.asar(?=[\\/])/, "app.asar.unpacked");
	return existsSync(packed) ? packed : path.join(here, script);
}

/** Command, arguments and environment that run one of our scripts. */
export function runScript(script) {
	const file = findScript(script);
	return process.versions.electron
		? { command: process.execPath, args: [file], env: { ELECTRON_RUN_AS_NODE: "1" } }
		: { command: process.execPath, args: [file], env: {} };
}

const NAME = process.platform === "win32" ? "as-timeline.cmd" : "as-timeline";

export const launcherPath = (dataDir = resolveDataDir()) => path.join(dataDir, "agent", NAME);

/** Writes the small launcher an agent runs; refreshed at every start, so moving the app is fine. */
export function writeLauncher(dataDir) {
	const { command, args, env } = runScript("cli.mjs");
	const file = launcherPath(dataDir);
	mkdirSync(path.dirname(file), { recursive: true });
	if (process.platform === "win32") {
		const set = Object.entries({ ...env, AS_TIMELINE_DATA: dataDir }).map(([key, value]) => `set "${key}=${value}"`);
		writeFileSync(file, ["@echo off", "setlocal", "chcp 65001 >nul", ...set, `"${command}" "${args[0]}" %*`, ""].join("\r\n"));
	} else {
		const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
		const set = Object.entries({ ...env, AS_TIMELINE_DATA: dataDir }).map(([key, value]) => `export ${key}=${quote(value)}`);
		writeFileSync(file, ["#!/bin/sh", ...set, `exec ${quote(command)} ${quote(args[0])} "$@"`, ""].join("\n"), { mode: 0o755 });
	}
	return file;
}
