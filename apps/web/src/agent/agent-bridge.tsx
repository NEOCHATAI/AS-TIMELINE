"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { getHost } from "./host";

/** A request can come twice while a page is loading. It must run once. */
const taken = new Set<string>();

/** Runs agent tool requests from the desktop shell against the live editor. */
export function AgentBridge() {
	const router = useRouter();
	const routerRef = useRef(router);

	useEffect(() => {
		routerRef.current = router;
	}, [router]);

	useEffect(() => {
		const host = getHost();
		if (!host) return;

		// One at a time, so two agent calls never interleave their edits.
		let queue = Promise.resolve();
		const unsubscribe = host.agent.onRequest(({ id, tool, args }) => {
			host.agent.received(id);
			if (taken.has(id)) return;
			taken.add(id);
			queue = queue.then(async () => {
				try {
					const { agentHandlers } = await import("./tools");
					const run = agentHandlers[tool];
					if (!run) throw new Error(`Unknown tool: ${tool}`);
					const result = await run(args, {
						navigate: (href) => routerRef.current.push(href),
					});
					host.agent.respond({ id, ok: true, result });
				} catch (error) {
					host.agent.respond({
						id,
						ok: false,
						error: error instanceof Error ? error.message : String(error),
					});
				}
			});
		});
		// Sent when agent access is switched off during an agent's export.
		const unsubscribeCancel = host.agent.onCancel(() => {
			import("@/core").then(({ EditorCore }) =>
				EditorCore.getInstance().project.cancelExport(),
			);
		});
		let stopChat: (() => void) | null = null;
		let isGone = false;
		import("@/assistant/session").then(({ startChat }) => {
			if (!isGone) stopChat = startChat();
		});
		host.agent.ready();
		return () => {
			isGone = true;
			stopChat?.();
			unsubscribe();
			unsubscribeCancel();
		};
	}, []);

	return null;
}
