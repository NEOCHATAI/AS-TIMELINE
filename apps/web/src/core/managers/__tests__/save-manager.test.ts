import { describe, expect, test } from "bun:test";
import type { EditorCore } from "@/core";
import { SaveManager, type SaveState } from "../save-manager";

/** An editor of which only the saving matters. `write` says whether it works. */
function setUp({ write }: { write: () => Promise<boolean> }) {
	const editor = {
		scenes: { subscribe: () => () => {} },
		timeline: { subscribe: () => () => {} },
		project: { getActive: () => ({}), getIsLoading: () => false, getMigrationState: () => ({ isMigrating: false }), saveCurrentProject: write },
	} as unknown as EditorCore;
	const save = new SaveManager({ editor, debounceMs: 5 });
	const states: SaveState[] = [];
	save.subscribe(() => states.push(save.getState()));
	return { save, states };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("saving", () => {
	test("says when it starts and when all of it is saved", async () => {
		const { save, states } = setUp({ write: async () => true });
		save.markDirty();
		save.markDirty();
		await pause(40);
		expect(states).toEqual(["saving", "saved"]);
		expect(save.getIsDirty()).toBe(false);
	});

	test("an edit during a save is saved too", async () => {
		let writes = 0;
		const { save, states } = setUp({
			write: async () => {
				writes++;
				await pause(15);
				return true;
			},
		});
		save.markDirty();
		await pause(12);
		save.markDirty();
		await pause(80);
		expect(writes).toBe(2);
		expect(states).toEqual(["saving", "saved"]);
	});

	test("what couldn't be saved stays to be saved", async () => {
		let hasRoom = false;
		const { save, states } = setUp({ write: async () => hasRoom });
		save.markDirty();
		await pause(40);
		expect(save.getHasFailed()).toBe(true);
		expect(save.getIsDirty()).toBe(true);
		hasRoom = true;
		await save.flush();
		expect(save.getHasFailed()).toBe(false);
		expect(save.getIsDirty()).toBe(false);
		expect(states).toEqual(["saving", "failed", "saved"]);
	});

	test("closing a project forgets a failed save", async () => {
		const { save } = setUp({ write: async () => false });
		await save.flush();
		expect(save.getHasFailed()).toBe(true);
		save.discard();
		expect(save.getHasFailed()).toBe(false);
		expect(save.getIsDirty()).toBe(false);
	});
});
