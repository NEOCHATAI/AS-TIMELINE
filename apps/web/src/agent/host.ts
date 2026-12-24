// The surface the desktop shell exposes to the editor (see shell/src/preload.cjs).
// It is absent when the web bundle runs in a plain browser.

import type { ChatEvent } from "@/assistant/types";

export interface AgentRequest {
	id: string;
	tool: string;
	args: Record<string, unknown>;
}

export type AgentResponse =
	| { id: string; ok: true; result: unknown }
	| { id: string; ok: false; error: string };

export interface AgentState {
	enabled: boolean;
	lastTool: string | null;
	lastAt: number | null;
	sessions: AgentSession[];
	installed: Array<{ id: string; name: string; isInstalled: boolean; isRegistered: boolean }>;
	/** The line people paste into their agent. */
	prompt: string;
	/** Agents that listen to the chat in the window, and the one that is working on a message. */
	chat: { listening: string[]; working: string | null };
}

export interface AgentSession {
	name: string;
	isLive: boolean;
	lastAt: number | null;
	lastTool: string | null;
}

export interface AsHost {
	agent: {
		onRequest(handler: (request: AgentRequest) => void): () => void;
		/** Says that this page has the request, so it isn't handed to the next one. */
		received(id: string): void;
		respond(response: AgentResponse): void;
		getState(): Promise<AgentState>;
		setEnabled(enabled: boolean): Promise<AgentState>;
		onState(handler: (state: AgentState) => void): () => void;
		ready(): void;
		onCancel(handler: () => void): () => void;
	};
	chat: {
		write(message: { text: string; context: unknown }): Promise<{ id: string }>;
		/** Takes a message back. False when an agent has it already. */
		withdraw(id: string): Promise<boolean>;
		stop(): Promise<void>;
		onEvent(handler: (event: ChatEvent) => void): () => void;
	};
	export: {
		/** Asks where to save. Null when the person changes their mind. */
		begin(suggestion: { name: string; extension: string }): Promise<{ token: string; path: string } | null>;
		write(token: string, chunk: ArrayBuffer, position: number): Promise<void>;
		finish(token: string): Promise<{ path: string; bytes: number }>;
		discard(token: string): Promise<void>;
		/** Progress on the taskbar icon; null clears it. */
		progress(share: number | null): void;
		reveal(path: string): void;
	};
	/** After saving on the way out. False when the page was only reloading. */
	continueClosing(): Promise<boolean>;
	setAppearance(dark: boolean): void;
}

export function getHost(): AsHost | null {
	if (typeof window === "undefined") return null;
	return (window as Window & { asHost?: AsHost }).asHost ?? null;
}

/** Id of the project the editor view has finished loading, if any. */
export const editorReady: { projectId: string | null } = { projectId: null };
