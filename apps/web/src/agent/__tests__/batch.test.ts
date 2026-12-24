import { describe, expect, test } from "bun:test";
import { fillIn, runBatch } from "../batch";
import type { Handler } from "../project-access";

describe("results of earlier steps", () => {
	const results = [{ id: "a", clips: [{ id: "b" }] }, { id: "c" }];

	test("are filled in at any depth", () => {
		expect(fillIn({ elementIds: ["$1.id", "$1.clips.0.id"], to: { clip: "$2.id" }, text: "costs $1.50 more", n: 3 }, results)).toEqual({
			elementIds: ["a", "b"],
			to: { clip: "c" },
			text: "costs $1.50 more",
			n: 3,
		});
	});

	test("that don't exist are named", () => {
		expect(() => fillIn("$3.id", results)).toThrow("$3.id points to a step that hasn't run yet.");
		expect(() => fillIn("$2.trackId", results)).toThrow("Step 2 returned nothing under trackId.");
		expect(() => fillIn("$2.constructor", results)).toThrow("returned nothing");
	});

	test("are not looked for in prices", () => {
		expect(fillIn({ text: "$1.50" }, results)).toEqual({ text: "$1.50" });
	});
});

describe("a batch", () => {
	const setUp = () => {
		const log: string[] = [];
		const mark = { last: undefined, length: 0, era: 0 };
		return {
			log,
			history: {
				getMark: () => mark,
				beginGroup: () => {
					log.push("begin");
					return () => void log.push("end");
				},
				undoSince: () => {
					log.push("undo");
					return true;
				},
			},
			handlers: {
				add: async ({ name }) => {
					log.push(`add ${name}`);
					return { id: `id-${name}` };
				},
				change: async ({ elementId }) => {
					log.push(`change ${elementId}`);
					if (elementId === "bad") throw new Error("No clip with id bad.");
				},
			} as Record<string, Handler>,
			context: { navigate: () => {} },
		};
	};

	test("runs in order as one step", async () => {
		const { log, ...rest } = setUp();
		const { results } = await runBatch({ ...rest, steps: [{ tool: "add", args: { name: "x" } }, { tool: "change", args: { elementId: "$1.id" } }] });
		expect(results).toEqual([{ id: "id-x" }, undefined]);
		expect(log).toEqual(["begin", "add x", "change id-x", "end"]);
	});

	test("is taken back as a whole when a step fails", async () => {
		const { log, ...rest } = setUp();
		const steps = [{ tool: "add", args: { name: "x" } }, { tool: "change", args: { elementId: "bad" } }, { tool: "add", args: { name: "y" } }];
		await expect(runBatch({ ...rest, steps })).rejects.toThrow("Step 2 (change): No clip with id bad. All steps were taken back.");
		expect(log).toEqual(["begin", "add x", "change bad", "undo", "end"]);
	});
});
