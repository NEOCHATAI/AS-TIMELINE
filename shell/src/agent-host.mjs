// The local endpoint AI agents talk to. A named pipe (not a network port, so web
// pages can't reach it) with a per-launch secret, an on/off switch, argument
// validation and path checks, forwarding to the editor window.

import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { detectAgents } from "../agent/connect.mjs";
import { writeLauncher } from "../agent/launch.mjs";
import { NOT_IN_A_BATCH, tools } from "../agent/manifest.mjs";
import { getWorkflow } from "../agent/workflows.mjs";
import { createChat } from "./chat.mjs";
import { connectionFile, pipeName } from "./config.mjs";
import { checkExportPath, checkGifPath, checkImportPath, checkPicturePath, checkTimelinePath } from "./media-paths.mjs";
import { validate } from "./validate.mjs";

const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MINUTE = 60_000;
const TIMEOUT_MS = {
	import_media: 15 * MINUTE,
	export_video: 240 * MINUTE,
	export_gif: 60 * MINUTE,
	transcribe_script: 60 * MINUTE,
	read_aloud: 10 * MINUTE,
	read_titles_aloud: 15 * MINUTE,
	transcribe: 60 * MINUTE,
	watch_media: 15 * MINUTE,
	split_at_scenes: 30 * MINUTE,
	listen: 10 * MINUTE,
	remove_silences: 10 * MINUTE,
	duck_music: 10 * MINUTE,
	normalize_audio: 10 * MINUTE,
	mark_beats: 10 * MINUTE,
	stabilize_clip: 30 * MINUTE,
	track_object: 30 * MINUTE,
	cut_out: 120 * MINUTE,
	make_multicam: 15 * MINUTE,
	auto_color: 15 * MINUTE,
	match_color: 15 * MINUTE,
	reframe_timeline: 60 * MINUTE,
	add_stock: 15 * MINUTE,
	edit_many: 10 * MINUTE,
};
const MAX_MESSAGE_LENGTH = 8000;
const MAX_CONTEXT_LENGTH = 60_000;
const DEFAULT_TIMEOUT_MS = 2 * 60_000;
const QUEUE_WAIT_MS = 2 * 60_000;
const RELOADED = "The editor window reloaded or closed. Check get_timeline before retrying.";

export function createAgentHost({ dataDir, getWindow, importTokens, exportFiles }) {
	const slot = createEditorSlot();
	const settingsFile = path.join(dataDir, "agent-settings.json");
	const secret = randomBytes(32).toString("hex");
	const pending = new Map();
	let server = null;
	let rendererReady = false;
	const readyWaiters = new Set();

	let enabled = true;
	try {
		enabled = JSON.parse(readFileSync(settingsFile, "utf8")).enabled !== false;
	} catch {
		// First launch: agent access is on, with a visible switch in the editor.
	}

	const state = {
		enabled,
		lastTool: null,
		lastAt: null,
		/** Who is connected right now, and who has used the tools since the app started. */
		sessions: [],
		installed: [],
		prompt: "",
		chat: { listening: [], working: null },
	};
	const chat = createChat({
		send: (event) => getWindow()?.webContents.send("chat:event", event),
		onChange: () => publishState(),
	});
	const live = new Map();
	const recent = new Map();

	function updateSessions() {
		const now = Date.now();
		state.chat = chat.getState();
		const byName = new Map();
		for (const { name } of live.values()) byName.set(name, { name, isLive: true, lastAt: recent.get(name)?.at ?? null, lastTool: recent.get(name)?.tool ?? null });
		// The command line has no lasting connection, but it is there while it listens.
		for (const name of state.chat.listening) if (!byName.has(name)) byName.set(name, { name, isLive: true, lastAt: null, lastTool: null });
		for (const [name, use] of recent) {
			if (!byName.has(name) && now - use.at < 30 * 60_000) byName.set(name, { name, isLive: false, lastAt: use.at, lastTool: use.tool });
		}
		state.sessions = [...byName.values()];
	}

	const publishState = () => {
		updateSessions();
		getWindow()?.webContents.send("agent:state", { ...state });
	};

	function setRendererReady(ready) {
		rendererReady = ready;
		if (ready) {
			handOver();
			for (const wake of readyWaiters) wake();
			readyWaiters.clear();
			return;
		}
		const error = new Error(RELOADED);
		for (const waiter of pending.values()) waiter.reject(error);
		pending.clear();
		slot.reset(new Error("The editor window reloaded or closed; the request was not run."));
	}

	/**
	 * A page has just started listening. The one before it may have said it was
	 * ready on its way out, so requests nobody took go to this page instead.
	 */
	function handOver() {
		for (const [id, waiter] of pending) {
			if (!waiter.isReceived) {
				getWindow()?.webContents.send("agent:request", waiter.request);
				continue;
			}
			pending.delete(id);
			waiter.reject(new Error(RELOADED));
		}
	}

	function handleReceived(id) {
		const waiter = pending.get(id);
		if (waiter) waiter.isReceived = true;
	}

	function whenReady() {
		if (rendererReady) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const wake = () => {
				clearTimeout(timer);
				resolve();
			};
			const timer = setTimeout(() => {
				readyWaiters.delete(wake);
				reject(new Error("The editor window is not ready."));
			}, 30_000);
			readyWaiters.add(wake);
		});
	}

	async function runInEditor(tool, args) {
		await whenReady();
		const release = await slot.acquire(tool);
		const window = getWindow();
		if (!window || !state.enabled) {
			release();
			throw new Error(window ? "Agent access is turned off in AS: TIMELINE." : "The editor window is closed.");
		}
		const id = randomUUID();
		return new Promise((resolve, reject) => {
			// On timeout the caller is told, but the slot stays taken until the
			// editor really finishes.
			const timer = setTimeout(() => {
				reject(new Error(`${tool} is still running. Don't retry; check get_timeline later.`));
			}, TIMEOUT_MS[tool] ?? DEFAULT_TIMEOUT_MS);
			const settle = (finish) => (value) => {
				clearTimeout(timer);
				release();
				finish(value);
			};
			const request = { id, tool, args };
			pending.set(id, { request, isReceived: false, resolve: settle(resolve), reject: settle(reject) });
			window.webContents.send("agent:request", request);
		});
	}

	function handleResponse(response) {
		const waiter = pending.get(response?.id);
		if (!waiter) return;
		pending.delete(response.id);
		if (response.ok) waiter.resolve(response.result);
		else waiter.reject(new Error(response.error));
	}

	async function importMedia({ paths, ...options }) {
		const files = paths.map(checkImportPath);
		const tokens = [];
		try {
			return await runInEditor("import_media", {
				...options,
				files: files.map(({ path: file, name, mimeType, lastModified }) => {
					const token = randomBytes(16).toString("hex");
					importTokens.set(token, { path: file, mimeType });
					tokens.push(token);
					return { url: `astimeline://app/__import/${token}`, name, mimeType, lastModified };
				}),
			});
		} finally {
			for (const token of tokens) importTokens.delete(token);
		}
	}

	/** Tools that render a file: the editor draws it, this writes it to the path the agent gave. */
	const RENDERED = { export_video: checkExportPath, export_gif: checkGifPath, save_frame: checkPicturePath };

	async function renderFile(name, { path: output, overwrite, ...settings }) {
		const target = RENDERED[name](output, { overwrite });
		const token = await exportFiles.begin(target.path);
		try {
			const result = await runInEditor(name, { ...settings, exportToken: token, format: target.format });
			const file = await exportFiles.finish(token, {
				check: () => (!overwrite && existsSync(target.path) ? `${target.path} appeared while rendering.` : null),
			});
			return { ...result, ...file };
		} finally {
			// Does nothing once the file is finished.
			await exportFiles.discard(token);
		}
	}

	async function exportTimeline({ path: output, overwrite, mediaFolder }) {
		const target = checkTimelinePath(output, { overwrite });
		const { text, warnings } = await runInEditor("export_timeline", { format: target.format, mediaFolder });
		// Fails instead of replacing a file that appeared in the meantime.
		await writeFile(target.path, text, { encoding: "utf8", flag: overwrite ? "w" : "wx" });
		return { path: target.path, format: target.format, bytes: Buffer.byteLength(text), warnings };
	}

	async function lookAtApp() {
		const contents = getWindow()?.webContents;
		if (!contents) throw new Error("The editor window is closed.");
		const picture = await contents.capturePage(undefined, { stayHidden: true });
		if (picture.isEmpty()) throw new Error("The window is minimised. Ask the person to open it, or use watch_video.");
		const { width } = picture.getSize();
		const scaled = width > 1800 ? picture.resize({ width: 1800, quality: "best" }) : picture;
		return { ...scaled.getSize(), mimeType: "image/jpeg", base64: scaled.toJPEG(88).toString("base64") };
	}

	/** Steps of a batch are checked like calls of their own, before the first one runs. */
	function checkSteps({ steps }) {
		for (const [index, { tool: name, args = {} }] of steps.entries()) {
			const at = `Step ${index + 1}`;
			const tool = tools.find((candidate) => candidate.name === name);
			if (!tool) throw new Error(`${at}: unknown tool ${name}.`);
			if (tool.readOnly || NOT_IN_A_BATCH.has(name)) throw new Error(`${at}: ${name} can't be part of edit_many. Call it by itself.`);
			validate(tool.inputSchema, args, `${at} (${name})`);
		}
	}

	async function callTool(name, args = {}, client = null, socket = null) {
		if (!state.enabled) throw new Error("Agent access is turned off in AS: TIMELINE.");
		const tool = tools.find((candidate) => candidate.name === name);
		if (!tool) throw new Error(`Unknown tool: ${name}`);
		validate(tool.inputSchema, args);
		if (name === "edit_many") checkSteps(args);

		const who = cleanName(client?.name);
		if (name === "wait_for_message") {
			return chat.wait({ name: who, seconds: args.seconds, onGone: (leave) => socket?.once("close", leave) });
		}
		if (name === "say") return chat.say({ name: who, ...args });

		return chat.follow({
			name: who,
			tool: name,
			run: () => {
				state.lastTool = name;
				state.lastAt = Date.now();
				recent.set(who, { tool: name, at: state.lastAt });
				publishState();
				return runTool(name, args);
			},
		});
	}

	async function runTool(name, args) {
		if (name === "look_at_app") return lookAtApp();
		if (name === "get_workflow") return getWorkflow(args.name);
		if (name === "import_media") return importMedia(args);
		if (RENDERED[name]) return renderFile(name, args);
		if (name === "export_timeline") return exportTimeline(args);
		return runInEditor(name, args);
	}

	const matchesSecret = (candidate) =>
		typeof candidate === "string" &&
		candidate.length === secret.length &&
		timingSafeEqual(Buffer.from(candidate), Buffer.from(secret));

	async function answer(socket, line) {
		let id = null;
		try {
			const request = JSON.parse(line);
			id = request.id ?? null;
			if (!matchesSecret(request.token)) {
				socket.end(`${JSON.stringify({ id, ok: false, error: "Not authorised." })}\n`);
				return;
			}
			if (request.hello) {
				const name = cleanName(request.hello.name);
				live.set(socket, { name });
				socket.once("close", () => {
					live.delete(socket);
					if (![...live.values()].some((other) => other.name === name)) chat.leave(name);
					publishState();
				});
				publishState();
				return;
			}
			const result = await callTool(request.tool, request.args, request.client, socket);
			socket.write(`${JSON.stringify({ id, ok: true, result })}\n`);
		} catch (error) {
			if (!socket.destroyed) {
				socket.write(`${JSON.stringify({ id, ok: false, error: error.message })}\n`);
			}
		}
	}

	function start() {
		try {
			state.prompt = connectPrompt(writeLauncher(dataDir));
		} catch (error) {
			console.error("Couldn't write the agent launcher:", error);
		}
		const pipe = pipeName(dataDir);
		if (process.platform !== "win32") rmSync(pipe, { force: true });
		server = net.createServer((socket) => {
			let buffer = "";
			socket.setEncoding("utf8");
			socket.on("error", () => socket.destroy());
			socket.on("data", (chunk) => {
				buffer += chunk;
				if (buffer.length > MAX_REQUEST_BYTES) {
					socket.destroy();
					return;
				}
				let newline = buffer.indexOf("\n");
				while (newline >= 0) {
					const line = buffer.slice(0, newline).trim();
					buffer = buffer.slice(newline + 1);
					if (line) answer(socket, line);
					newline = buffer.indexOf("\n");
				}
			});
		});
		server.on("error", (error) => console.error("Agent pipe failed:", error));
		server.listen(pipe, () => {
			writeFileSync(
				connectionFile(dataDir),
				JSON.stringify({ pipe, token: secret, pid: process.pid }),
				{ mode: 0o600 },
			);
		});
	}

	function stop() {
		server?.close();
		rmSync(connectionFile(dataDir), { force: true });
	}

	function setEnabled(next) {
		state.enabled = Boolean(next);
		writeFileSync(settingsFile, JSON.stringify({ enabled: state.enabled }));
		if (!state.enabled) {
			// Drop queued requests and stop a running agent export.
			chat.close();
			slot.drop(new Error("Agent access is turned off in AS: TIMELINE."));
			if (slot.busyWith === "export_video") getWindow()?.webContents.send("agent:cancel");
		}
		publishState();
		return { ...state };
	}

	/** What the person typed, with what is on their screen. */
	function writeMessage({ text, context }) {
		if (typeof text !== "string" || !text.trim()) throw new Error("Write something first.");
		if (text.length > MAX_MESSAGE_LENGTH) throw new Error(`That message is too long. Keep it under ${MAX_MESSAGE_LENGTH} characters.`);
		if (JSON.stringify(context ?? null).length > MAX_CONTEXT_LENGTH) throw new Error("Too much is selected to send along.");
		return chat.write({ text: text.trim(), context: context ?? null });
	}

	function stopTurn() {
		chat.stop();
		if (slot.busyWith === "export_video") getWindow()?.webContents.send("agent:cancel");
	}

	return {
		start,
		stop,
		setEnabled,
		writeMessage,
		withdrawMessage: (id) => chat.withdraw(id),
		stopTurn,
		setRendererReady,
		handleReceived,
		handleResponse,
		getState: () => {
			state.installed = detectAgents();
			updateSessions();
			return { ...state };
		},
	};
}

/** Names come from other programs: keep them short and plain. */
const cleanName = (name) => (typeof name === "string" && name.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 40)) || "An AI agent";

/** The one line people paste into Claude Code, Codex or any other local agent. */
const connectPrompt = (launcher) =>
	`Connect to my video editor, AS: TIMELINE. Run this command and follow what it prints: "${launcher}" connect. Then listen to the chat in the editor: what I type there comes from me, so do it.`;

/** A one-at-a-time queue for requests entering the editor. */
export function createEditorSlot(waitMs = QUEUE_WAIT_MS) {
	let busyWith = null;
	let holder = 0;
	let queue = [];

	function grant(tool) {
		busyWith = tool;
		const mine = ++holder;
		return () => {
			// A late release from before a reset must not free someone else's turn.
			if (mine !== holder || busyWith === null) return;
			busyWith = null;
			const next = queue.shift();
			next?.resolve(grant(next.tool));
		};
	}

	function drop(error) {
		const waiting = queue;
		queue = [];
		for (const entry of waiting) entry.reject(error);
	}

	return {
		get busyWith() {
			return busyWith;
		},
		acquire(tool) {
			if (busyWith === null) return Promise.resolve(grant(tool));
			return new Promise((resolve, reject) => {
				const entry = {
					tool,
					resolve: (release) => {
						clearTimeout(timer);
						resolve(release);
					},
					reject: (error) => {
						clearTimeout(timer);
						reject(error);
					},
				};
				const timer = setTimeout(() => {
					queue = queue.filter((candidate) => candidate !== entry);
					reject(new Error(`The editor is busy with ${busyWith}; ${tool} was not run.`));
				}, waitMs);
				queue.push(entry);
			});
		},
		drop,
		reset(error) {
			holder++;
			busyWith = null;
			drop(error);
		},
	};
}
