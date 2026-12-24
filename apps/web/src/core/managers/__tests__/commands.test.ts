import { describe, expect, test } from "bun:test";
import { Command } from "@/commands/base-command";
import type { EditorCore } from "@/core";
import { CommandManager } from "../commands";

function setUp() {
	const log: string[] = [];
	const editor = {
		scenes: { getActiveSceneOrNull: () => null, getScenes: () => [], fitClips: () => {} },
		selection: { getSnapshot: () => ({}) },
	} as unknown as EditorCore;
	const commands = new CommandManager(editor);
	class Step extends Command {
		constructor(private readonly name: string) {
			super();
		}
		execute() {
			log.push(this.name);
			return undefined;
		}
		undo() {
			log.push(`-${this.name}`);
		}
	}
	const run = (name: string) => commands.execute({ command: new Step(name) });
	const since = (act: () => void) => {
		log.length = 0;
		act();
		return log.join(" ");
	};
	return { commands, run, since };
}

describe("steps that belong together", () => {
	test("are undone and redone in one go", () => {
		const { commands, run, since } = setUp();
		run("a");
		const end = commands.beginGroup();
		run("b");
		run("c");
		end();
		run("d");
		expect(since(() => commands.undo())).toBe("-d");
		expect(since(() => commands.undo())).toBe("-c -b");
		expect(since(() => commands.redo())).toBe("b c");
		expect(since(() => commands.undo())).toBe("-c -b");
		expect(since(() => commands.undo())).toBe("-a");
		expect(commands.canUndo()).toBe(false);
	});

	test("two groups in a row stay two steps", () => {
		const { commands, run, since } = setUp();
		for (const names of [["a", "b"], ["c"]]) {
			const end = commands.beginGroup();
			names.forEach(run);
			end();
		}
		expect(since(() => commands.undo())).toBe("-c");
		expect(since(() => commands.undo())).toBe("-b -a");
	});

	test("a group inside a group doesn't end the outer one", () => {
		const { commands, run, since } = setUp();
		const endOuter = commands.beginGroup();
		run("a");
		const endInner = commands.beginGroup();
		run("b");
		endInner();
		run("c");
		endOuter();
		expect(since(() => commands.undo())).toBe("-c -b -a");
	});
});

describe("taking back everything since a moment", () => {
	test("undoes what came after it, and nothing before", () => {
		const { commands, run, since } = setUp();
		run("a");
		const mark = commands.getMark();
		run("b");
		run("c");
		expect(commands.getStepsSince(mark)).toBe(2);
		expect(since(() => expect(commands.undoSince(mark)).toBe(true))).toBe("-c -b");
		expect(commands.undoSince(mark)).toBe(false);
	});

	test("is refused once something before it was undone", () => {
		const { commands, run, since } = setUp();
		run("a");
		run("b");
		const mark = commands.getMark();
		commands.undo();
		run("other");
		run("more");
		expect(commands.getStepsSince(mark)).toBeNull();
		expect(since(() => expect(commands.undoSince(mark)).toBe(false))).toBe("");
	});

	test("ends when another project opens", () => {
		const { commands, run } = setUp();
		const mark = commands.getMark();
		commands.clear();
		run("in the other project");
		expect(commands.undoSince(mark)).toBe(false);
	});
});
