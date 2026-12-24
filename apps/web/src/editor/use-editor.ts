import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { EditorCore } from "@/core";

const SNAPSHOT_UNSET = Symbol("snapshotUnset");

function isShallowEqual({
	a,
	b,
}: {
	a: unknown;
	b: unknown;
}): boolean {
	if (Object.is(a, b)) return true;
	if (!Array.isArray(a) || !Array.isArray(b)) return false;
	if (a.length !== b.length) return false;
	return a.every((item, i) => Object.is(item, b[i]));
}

const subscribeNone = () => () => {};

const listeners = new Set<() => void>();
let stopListening: (() => void) | null = null;

/**
 * All components share one subscription to the editor. Hundreds of clips and
 * controls each holding ten of their own made every mount and change slower.
 */
function subscribeToEditor(onChange: () => void): () => void {
	listeners.add(onChange);
	stopListening ??= listenToManagers();
	return () => {
		listeners.delete(onChange);
		if (listeners.size > 0) return;
		stopListening?.();
		stopListening = null;
	};
}

function listenToManagers(): () => void {
	const editor = EditorCore.getInstance();
	const tellAll = () => {
		for (const listener of listeners) listener();
	};
	const unsubscribers = [
		editor.playback,
		editor.timeline,
		editor.scenes,
		editor.project,
		editor.media,
		editor.renderer,
		editor.selection,
		editor.clipboard,
		editor.diagnostics,
		editor.command,
	].map((manager) => manager.subscribe(tellAll));
	return () => {
		for (const unsubscribe of unsubscribers) unsubscribe();
	};
}

export function useEditor(): EditorCore;
export function useEditor<T>(selector: (editor: EditorCore) => T): T;
export function useEditor<T>(
	selector?: (editor: EditorCore) => T,
): EditorCore | T {
	const editor = useMemo(() => EditorCore.getInstance(), []);
	const snapshotCacheRef = useRef<T | typeof SNAPSHOT_UNSET>(SNAPSHOT_UNSET);

	const getSnapshot = useCallback((): EditorCore | T => {
		if (!selector) {
			return editor;
		}

		const next = selector(editor);
		if (
			snapshotCacheRef.current !== SNAPSHOT_UNSET &&
			isShallowEqual({
				a: snapshotCacheRef.current,
				b: next,
			})
		) {
			return snapshotCacheRef.current;
		}

		snapshotCacheRef.current = next;
		return next;
	}, [editor, selector]);

	return useSyncExternalStore(
		selector ? subscribeToEditor : subscribeNone,
		getSnapshot,
		getSnapshot,
	);
}
