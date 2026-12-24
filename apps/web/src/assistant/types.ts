// The chat with an AI agent. Events come from shell/src/chat.mjs.

export type ChatEvent =
	| { type: "taken"; by: string; ids: string[] }
	| { type: "tool"; id: string; tool: string; by: string }
	| { type: "tool-done"; id: string; ok: boolean; error?: string }
	| { type: "say"; by: string; text: string }
	| { type: "done"; by: string; reason: TurnEnd };

export type TurnEnd = "finished" | "stopped" | "left";

export interface PersonMessage {
	kind: "person";
	id: string;
	text: string;
	/** No agent has it yet. */
	isWaiting: boolean;
}

export interface AgentMessage {
	kind: "agent";
	id: string;
	by: string;
	text: string;
}

export interface WorkStep {
	id: string;
	tool: string;
	state: "running" | "ok" | "failed";
	error?: string;
}

/** Tools an agent used without saying anything in between. */
export interface Work {
	kind: "work";
	id: string;
	steps: WorkStep[];
}

/** The end of what an agent did for a message. */
export interface TurnResult {
	kind: "result";
	id: string;
	by: string;
	reason: TurnEnd;
	/** Undo steps it made. */
	changes: number;
	isUndone: boolean;
}

export type ChatEntry = PersonMessage | AgentMessage | Work | TurnResult;
