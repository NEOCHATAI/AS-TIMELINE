// Where the app keeps its data, and how agent clients find the running app.
// Shared by the Electron main process and the Node-based MCP server and CLI.

import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Projects and imported media live here: the person's own app folder, unless a
 * build sets another place (app-config.json). AS_TIMELINE_DATA overrides both.
 */
export function resolveDataDir() {
	if (process.env.AS_TIMELINE_DATA) return path.resolve(process.env.AS_TIMELINE_DATA);
	const configFile = path.join(shellRoot, "app-config.json");
	if (existsSync(configFile)) {
		const { dataDir } = JSON.parse(readFileSync(configFile, "utf8"));
		if (dataDir && existsSync(path.parse(dataDir).root)) return dataDir;
	}
	const home = os.homedir();
	const base =
		process.platform === "darwin"
			? path.join(home, "Library", "Application Support")
			: (process.env.LOCALAPPDATA ?? process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"));
	return path.join(base, "AS TIMELINE");
}

/** File holding the pipe name and secret of the running app. */
export const connectionFile = (dataDir) => path.join(dataDir, "agent-connection.json");

export function pipeName(dataDir) {
	const id = createHash("sha256").update(path.resolve(dataDir).toLowerCase()).digest("hex").slice(0, 12);
	return process.platform === "win32"
		? `\\\\.\\pipe\\as-timeline-${id}`
		: path.join(os.tmpdir(), `as-timeline-${id}.sock`);
}
