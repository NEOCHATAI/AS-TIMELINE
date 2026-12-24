// The chat in the editor window. What a person types there goes to an agent
// they already have open (Claude Code, Codex or another), which waits for it
// with the wait_for_message tool, edits with the other tools, and answers with
// say. The app starts no agent and needs no account of its own.

import { randomUUID } from "node:crypto";

export const DEFAULT_WAIT_SECONDS = 540;
const MINUTE = 60_000;
/** After this long without a message an agent is told to stop listening, which saves the person's quota. */
const QUIET_MS = 60 * MINUTE;
/** An agent that does nothing for this long has left, or forgot to say it was done. */
const LOST_MS = 10 * MINUTE;
/** How long an agent that was stopped is kept from going on. */
const STOPPED_MS = 2 * MINUTE;

const HOW_TO =
	"This was typed by the person in the chat of AS: TIMELINE. Do it with the other tools, looking and listening where that helps. Answer with say, in a sentence or two, with done: true. Then call wait_for_message again.";
const KEEP_LISTENING = "Nothing yet. Call wait_for_message again to keep listening.";
const STOP_LISTENING = "Nothing for an hour. Stop listening and end your turn; the person can ask you to listen again.";
const STOPPED = "The person pressed Stop. Change nothing more, and call wait_for_message for what they want next.";

export function createChat({ send, onChange = () => {}, now = Date.now }) {
	/** Typed, and not yet handed to an agent. */
	let waiting = [];
	/** Agents that are listening, the one that waits longest first. */
	const listeners = [];
	/** The agent that is working on a message. */
	let turn = null;
	let lostTimer = null;
	const stopped = new Map();
	/** Since when each agent has heard nothing. */
	const quietSince = new Map();

	const getState = () => ({ listening: [...new Set(listeners.map(({ name }) => name))], working: turn?.name ?? null });

	const touch = () => {
		clearTimeout(lostTimer);
		if (!turn) return;
		lostTimer = setTimeout(() => endTurn("left"), LOST_MS);
		lostTimer.unref?.();
	};

	function endTurn(reason) {
		if (!turn) return;
		const { name } = turn;
		turn = null;
		clearTimeout(lostTimer);
		send({ type: "done", by: name, reason });
		// Whoever finished listens again in a moment. Anyone else can only take over from one that is gone.
		if (reason !== "finished") handOut();
		onChange();
	}

	function take(name) {
		const messages = waiting;
		waiting = [];
		quietSince.delete(name);
		stopped.delete(name);
		turn = { name };
		touch();
		send({ type: "taken", by: name, ids: messages.map(({ id }) => id) });
		return { message: messages.map(({ text }) => text).join("\n\n"), editor: messages.at(-1).context };
	}

	function handOut() {
		if (waiting.length === 0 || turn) return;
		const listener = listeners.shift();
		listener?.finish({ ...take(listener.name), note: HOW_TO });
	}

	/** From the window. */
	function write({ text, context }) {
		const message = { id: randomUUID(), text, context };
		waiting.push(message);
		handOut();
		onChange();
		return { id: message.id };
	}

	/** From the window: takes back a message nobody has yet. */
	function withdraw(id) {
		const before = waiting.length;
		waiting = waiting.filter((message) => message.id !== id);
		return waiting.length < before;
	}

	function stop() {
		if (!turn) return;
		stopped.set(turn.name, now());
		endTurn("stopped");
	}

	/** Resolves with a message, or with none after the time is up. `onGone` is called with what to run if the agent goes away. */
	function wait({ name, seconds = DEFAULT_WAIT_SECONDS, onGone }) {
		// Listening again means that the last thing is finished.
		if (turn?.name === name) endTurn("finished");
		stopped.delete(name);
		if (!quietSince.has(name)) quietSince.set(name, now());
		return new Promise((resolve) => {
			const leave = () => {
				clearTimeout(timer);
				const at = listeners.indexOf(listener);
				if (at >= 0) listeners.splice(at, 1);
				onChange();
			};
			const listener = {
				name,
				finish: (result) => {
					leave();
					resolve(result);
				},
			};
			const timer = setTimeout(() => {
				const isQuiet = now() - (quietSince.get(name) ?? now()) >= QUIET_MS;
				if (isQuiet) quietSince.delete(name);
				listener.finish({ message: null, note: isQuiet ? STOP_LISTENING : KEEP_LISTENING });
			}, seconds * 1000);
			listeners.push(listener);
			onGone?.(leave);
			handOut();
			onChange();
		});
	}

	function say({ name, text, done = false }) {
		requireGoing(name);
		send({ type: "say", by: name, text });
		if (turn?.name !== name) return { shown: true };
		if (done) endTurn("finished");
		else touch();
		return { shown: true, ...(done && { next: "Call wait_for_message to hear what they want next." }) };
	}

	function requireGoing(name) {
		const at = stopped.get(name);
		if (at === undefined) return;
		if (now() - at < STOPPED_MS) throw new Error(STOPPED);
		stopped.delete(name);
	}

	/** Runs one of the other tools, showing it in the chat while the agent works on a message. */
	async function follow({ name, tool, run }) {
		requireGoing(name);
		if (turn?.name !== name) return run();
		const mine = turn;
		const id = randomUUID();
		touch();
		clearTimeout(lostTimer); // Some tools take long.
		send({ type: "tool", id, tool, by: name });
		try {
			const result = await run();
			send({ type: "tool-done", id, ok: true });
			// Something typed meanwhile, such as a correction, arrives with this result.
			if (turn !== mine || waiting.length === 0 || result === null || typeof result !== "object" || Array.isArray(result)) return result;
			const { message, editor } = take(name);
			turn = mine;
			return { ...result, fromThePerson: { message, editor, note: "Typed just now in the chat of AS: TIMELINE, while you work. Take it into account." } };
		} catch (error) {
			send({ type: "tool-done", id, ok: false, error: error.message });
			throw error;
		} finally {
			if (turn === mine) touch();
		}
	}

	/** An agent's program ended. */
	function leave(name) {
		quietSince.delete(name);
		if (turn?.name === name) endTurn("left");
	}

	/** Agent access was switched off. */
	function close() {
		for (const listener of [...listeners]) listener.finish({ message: null, note: "Agent access is turned off in AS: TIMELINE. Stop listening." });
		endTurn("stopped");
	}

	return { write, withdraw, stop, wait, say, follow, leave, close, getState };
}
