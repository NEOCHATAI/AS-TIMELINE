// Keeps versions by itself: how the project was when it was opened, and then
// every few minutes while it changes.

import type { EditorCore } from "@/core";
import type { TProject } from "@/project/types";
import { keepSnapshot, snapshotOf } from "./actions";
import { isDue } from "./policy";
import { listVersions } from "./storage";

const isSame = (a: TProject | null, b: TProject | null) => a?.scenes === b?.scenes && a?.settings === b?.settings;

/** Starts for the project that is open. Returns what stops it. */
export function startKeepingVersions({ editor, now = Date.now }: { editor: EditorCore; now?: () => number }): () => void {
	const opened = snapshotOf({ editor });
	if (!opened) return () => {};
	const openedAt = now();
	let last: TProject = opened;
	let lastAt = openedAt;
	let hasChanged = false;
	let queue = Promise.resolve();

	const keepOpened = async () => {
		const [newest] = await listVersions({ projectId: opened.metadata.id });
		// Closed a moment ago and opened again: it is in the list already.
		if (newest && newest.at >= opened.metadata.updatedAt.getTime()) return;
		if (opened.scenes.every(({ tracks }) => [...tracks.overlay, tracks.main, ...tracks.audio].every((track) => track.elements.length === 0))) return;
		await keepSnapshot({ project: opened, reason: "opened", at: openedAt });
	};

	const check = async () => {
		if (editor.save.getState() !== "saved") return;
		const current = snapshotOf({ editor });
		if (!current || current.metadata.id !== opened.metadata.id || isSame(current, last)) return;
		if (!hasChanged) {
			hasChanged = true;
			await keepOpened();
		}
		if (!isDue({ lastAt, now: now() })) return;
		last = current;
		lastAt = now();
		await keepSnapshot({ project: current, reason: "auto" });
	};

	const run = () => {
		// A full disk is reported by the save itself.
		queue = queue.then(check).catch((error) => console.warn("No version was kept:", error));
	};
	return editor.save.subscribe(run);
}
