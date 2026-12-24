// Talks to the running AS: TIMELINE app, starting it if needed.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectionFile, resolveDataDir } from "../src/config.mjs";

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readConfig() {
	try {
		return JSON.parse(readFileSync(path.join(shellRoot, "app-config.json"), "utf8"));
	} catch {
		return {};
	}
}

function connect() {
	return new Promise((resolve, reject) => {
		const info = JSON.parse(readFileSync(connectionFile(resolveDataDir()), "utf8"));
		const socket = net.connect(info.pipe);
		socket.once("error", reject);
		socket.once("connect", () => resolve({ socket, token: info.token }));
	});
}

async function connectOrLaunch() {
	try {
		return await connect();
	} catch {
		// The packaged app runs this very script, so it knows where it is.
		const appPath = process.versions.electron ? process.execPath : readConfig().appPath;
		if (!appPath || !existsSync(appPath) || process.env.AS_TIMELINE_NO_LAUNCH) {
			throw new Error("AS: TIMELINE is not running. Open it and try again.");
		}
		const env = { ...process.env };
		delete env.ELECTRON_RUN_AS_NODE;
		spawn(appPath, [], { detached: true, stdio: "ignore", env }).unref();
	}
	const deadline = Date.now() + 45_000;
	while (Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 500));
		try {
			return await connect();
		} catch {
			// Still starting.
		}
	}
	throw new Error("AS: TIMELINE did not start in time.");
}

/**
 * Tells the app who is connected for as long as this process lives, so its
 * window can show "Claude Code is connected". Never starts the app.
 */
export function announce(client) {
	let socket = null;
	let isDone = false;
	const tryConnect = async () => {
		if (isDone) return;
		try {
			const opened = await connect();
			socket = opened.socket;
			socket.on("error", () => {});
			socket.on("data", () => {});
			socket.on("close", () => {
				socket = null;
				if (!isDone) setTimeout(tryConnect, 5000).unref();
			});
			socket.unref();
			socket.write(`${JSON.stringify({ token: opened.token, hello: client })}\n`);
		} catch {
			setTimeout(tryConnect, 5000).unref();
		}
	};
	void tryConnect();
	return () => {
		isDone = true;
		socket?.destroy();
	};
}

export async function callTool(tool, args = {}, client = undefined) {
	const { socket, token } = await connectOrLaunch();
	const id = randomUUID();
	return new Promise((resolve, reject) => {
		let buffer = "";
		socket.setEncoding("utf8");
		socket.on("data", (chunk) => {
			buffer += chunk;
			const newline = buffer.indexOf("\n");
			if (newline < 0) return;
			const reply = JSON.parse(buffer.slice(0, newline));
			socket.end();
			if (reply.ok) resolve(reply.result);
			else reject(new Error(reply.error));
		});
		socket.on("error", reject);
		socket.on("close", () => reject(new Error("AS: TIMELINE closed the connection.")));
		socket.write(`${JSON.stringify({ id, token, tool, args, client })}\n`);
	});
}
