// Keeps the conversation going while the panel is closed, and remembers what
// each answer changed so it can be taken back in one go.

import { getHost } from "@/agent/host";
import type { HistoryMark } from "@/core/managers/commands";
import { EditorCore } from "@/core";
import type { TProject } from "@/project/types";
import { generateUUID } from "@/utils/id";
import { keepSnapshot, snapshotOf } from "@/versions/actions";
import { addEvent } from "./log";
import { describeScreen } from "./screen";
import { useChat } from "./store";
import type { ChatEvent } from "./types";

interface Turn {
	mark: HistoryMark;
	before: TProject | null;
	at: number;
}

let turn: Turn | null = null;
/** Per finished answer, the moments before and after it. */
const marks = new Map<string, { start: HistoryMark; end: HistoryMark }>();
/** Messages an agent has. The news can be here before the message is in the list. */
const taken = new Set<string>();

function handle(event: ChatEvent) {
	const editor = EditorCore.getInstance();
	if (event.type === "taken") for (const id of event.ids) taken.add(id);
	// A message that arrives in the middle of the work belongs to the same answer.
	if (event.type === "taken" && !turn) turn = { mark: editor.command.getMark(), before: snapshotOf({ editor }), at: Date.now() };

	const ended = event.type === "done" ? turn : null;
	const changes = ended ? (editor.command.getStepsSince(ended.mark) ?? 0) : 0;
	const entries = addEvent({ entries: useChat.getState().entries, event, makeId: generateUUID, changes });
	useChat.setState({ entries });
	if (!ended) return;

	turn = null;
	const result = entries.at(-1);
	if (result?.kind !== "result" || changes === 0) return;
	marks.set(result.id, { start: ended.mark, end: editor.command.getMark() });
	if (ended.before) {
		keepSnapshot({ project: ended.before, reason: "agent", at: ended.at }).catch((error) => console.warn("No version was kept:", error));
	}
}

/** Listens for as long as the window is open. Returns what stops it. */
export function startChat(): () => void {
	const host = getHost();
	if (!host) return () => {};
	const unsubscribe = [host.chat.onEvent(handle), host.agent.onState((agents) => useChat.setState({ agents }))];
	host.agent.getState().then((agents) => useChat.setState({ agents }));
	return () => {
		for (const stop of unsubscribe) stop();
	};
}

export async function sendMessage(text: string): Promise<void> {
	const host = getHost();
	if (!host) throw new Error("The chat needs the desktop app.");
	// The agent may have it before the answer to this call is here.
	const early = useChat.getState().entries.length;
	const { id } = await host.chat.write({ text, context: describeScreen() });
	const { entries } = useChat.getState();
	const message = { kind: "person" as const, id, text: text.trim(), isWaiting: !taken.has(id) };
	useChat.setState({ entries: [...entries.slice(0, early), message, ...entries.slice(early)] });
}

export async function takeBackMessage(id: string): Promise<void> {
	if (!(await getHost()?.chat.withdraw(id))) return;
	const { entries } = useChat.getState();
	const message = entries.find((entry) => entry.id === id);
	useChat.setState({
		entries: entries.filter((entry) => entry.id !== id),
		...(message?.kind === "person" && !useChat.getState().draft && { draft: message.text }),
	});
}

export const stopAgent = () => getHost()?.chat.stop();

/** Whether an answer can be taken back in one go: only while nothing was changed after it. */
export function canUndoAnswer(id: string): boolean {
	const mark = marks.get(id);
	if (!mark) return false;
	const { command } = EditorCore.getInstance();
	return command.getStepsSince(mark.end) === 0 && Boolean(command.getStepsSince(mark.start));
}

export function undoAnswer(id: string): boolean {
	const mark = marks.get(id);
	if (!mark || !canUndoAnswer(id) || !EditorCore.getInstance().command.undoSince(mark.start)) return false;
	useChat.setState(({ entries }) => ({ entries: entries.map((entry) => (entry.kind === "result" && entry.id === id ? { ...entry, isUndone: true } : entry)) }));
	return true;
}
