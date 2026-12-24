// Several tools in one go: one undo step, and all or nothing.

import type { CommandManager } from "@/core/managers/commands";
import type { AgentContext, Handler } from "./project-access";

export interface BatchStep {
	tool: string;
	args?: Record<string, unknown>;
}

/** A dollar amount such as $1.50 is not one: the first name starts with a letter. */
const REFERENCE = /^\$(\d+)(\.[a-z][\w-]*(?:\.[\w-]+)*)$/i;

/** Replaces "$1.id" by what step 1 returned under id, at any depth. */
export function fillIn(value: unknown, results: readonly unknown[]): unknown {
	if (Array.isArray(value)) return value.map((item) => fillIn(item, results));
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillIn(item, results)]));
	}
	const match = typeof value === "string" ? REFERENCE.exec(value) : null;
	if (!match) return value;
	const step = Number(match[1]);
	if (step < 1 || step > results.length) throw new Error(`${value} points to a step that hasn't run yet.`);
	let found = results[step - 1];
	for (const key of match[2].slice(1).split(".")) {
		found = found !== null && typeof found === "object" && Object.hasOwn(found, key) ? (found as Record<string, unknown>)[key] : undefined;
	}
	if (found === undefined) throw new Error(`Step ${step} returned nothing under ${match[2].slice(1)}.`);
	return found;
}

export async function runBatch({
	steps,
	handlers,
	context,
	history,
}: {
	steps: readonly BatchStep[];
	handlers: Record<string, Handler>;
	context: AgentContext;
	history: Pick<CommandManager, "beginGroup" | "getMark" | "undoSince">;
}): Promise<{ results: unknown[] }> {
	const mark = history.getMark();
	const endGroup = history.beginGroup();
	const results: unknown[] = [];
	try {
		for (const [index, { tool, args = {} }] of steps.entries()) {
			try {
				const run = handlers[tool];
				if (!run) throw new Error("Unknown tool.");
				results.push(await run(fillIn(args, results) as Record<string, unknown>, context));
			} catch (error) {
				history.undoSince(mark);
				throw new Error(`Step ${index + 1} (${tool}): ${error instanceof Error ? error.message : String(error)} All steps were taken back.`);
			}
		}
	} finally {
		endGroup();
	}
	return { results };
}
