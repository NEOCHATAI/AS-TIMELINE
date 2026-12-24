import type { EditorCore } from "@/core";
import type { Command, CommandResult } from "@/commands";
import type { EditorSelectionSnapshot } from "@/selection/editor-selection";
import { applyRippleAdjustments, computeRippleAdjustments } from "@/ripple";
import { respectLocks } from "@/editing/locks";
import type { SceneTracks } from "@/timeline/types";

interface CommandHistoryEntry {
	command: Command;
	previousSelection: EditorSelectionSnapshot;
	selectionOverride?: EditorSelectionSnapshot;
	/** Whether gaps were closed after this command, so redo does the same. */
	ripple: boolean;
	/** The timeline that was on screen. Undo and redo only make sense there. */
	sceneId: string | undefined;
	/** Steps with the same number are undone and redone together. */
	group: number | undefined;
}

/** A moment in the history. Hold on to it, and don't look inside. */
export interface HistoryMark {
	readonly last: object | undefined;
	readonly length: number;
	/** Counts how often the history was cleared, so a mark ends with its project. */
	readonly era: number;
}

export class CommandManager {
	public isRippleEnabled = false;
	private history: CommandHistoryEntry[] = [];
	private redoStack: CommandHistoryEntry[] = [];
	private reactors: Array<() => void> = [];
	private listeners = new Set<() => void>();
	private group: number | undefined;
	private lastGroup = 0;
	private era = 0;

	constructor(private editor: EditorCore) {}

	/** Notified when undo/redo availability changes. */
	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	execute({
		command,
		ripple = this.isRippleEnabled,
	}: {
		command: Command;
		ripple?: boolean;
	}): Command {
		const beforeTracks = ripple
			? (this.editor.scenes.getActiveSceneOrNull()?.tracks ?? null)
			: null;
		const previousSelection = this.getSelectionSnapshot();
		const before = this.editor.scenes.getActiveSceneOrNull();
		const sceneId = before?.id;
		const result = command.execute();
		this.applyRippleIfEnabled({ beforeTracks });
		respectLocks({ editor: this.editor, command, before });
		const selectionOverride = this.applySelectionOverride(result);
		this.runReactors();
		this.history.push({
			command,
			previousSelection,
			selectionOverride,
			ripple,
			sceneId,
			group: this.group,
		});
		this.redoStack = [];
		this.notify();
		return command;
	}

	push({ command }: { command: Command }): void {
		this.history.push({
			command,
			previousSelection: this.getSelectionSnapshot(),
			ripple: this.isRippleEnabled,
			sceneId: this.editor.scenes.getActiveSceneOrNull()?.id,
			group: this.group,
		});
		this.redoStack = [];
		this.notify();
	}

	registerReactor(reactor: () => void): void {
		this.reactors.push(reactor);
	}

	/**
	 * Makes everything done until the returned function is called one step for
	 * undo and redo. A group inside a group belongs to the outer one.
	 */
	beginGroup(): () => void {
		if (this.group !== undefined) return () => {};
		const mine = ++this.lastGroup;
		this.group = mine;
		return () => {
			if (this.group === mine) this.group = undefined;
		};
	}

	/** Marks this moment, for `getStepsSince` and `undoSince`. */
	getMark(): HistoryMark {
		return { last: this.history.at(-1), length: this.history.length, era: this.era };
	}

	/** How many steps were added after the mark, or null when something before it was undone. */
	getStepsSince(mark: HistoryMark): number | null {
		if (mark.era !== this.era || mark.length > this.history.length) return null;
		if (mark.length > 0 && this.history[mark.length - 1] !== mark.last) return null;
		return this.history.length - mark.length;
	}

	/** Takes back everything done after the mark. False when that is no longer possible. */
	undoSince(mark: HistoryMark): boolean {
		if (!this.getStepsSince(mark)) return false;
		while (this.history.length > mark.length) this.undoOne();
		return true;
	}

	undo(): void {
		const group = this.history.at(-1)?.group;
		this.undoOne();
		while (group !== undefined && this.history.at(-1)?.group === group) this.undoOne();
	}

	redo(): void {
		const group = this.redoStack.at(-1)?.group;
		this.redoOne();
		while (group !== undefined && this.redoStack.at(-1)?.group === group) this.redoOne();
	}

	private undoOne(): void {
		if (this.history.length === 0) return;
		const entry = this.history.pop();
		if (entry) {
			this.showSceneOf(entry);
			entry.command.undo();
			this.editor.scenes.fitClips();
			// Only restore selection for commands that explicitly changed it.
			// Commands without selection intent leave selection untouched,
			// preserving any UI-driven selection changes (clicks, box select)
			// that happened between commands. Commands that remove editor-owned
			// selection targets must declare a selection override to clear stale refs.
			if (entry.selectionOverride !== undefined) {
				this.editor.selection.restoreSnapshot({
					snapshot: entry.previousSelection,
				});
			}
			this.redoStack.push(entry);
			this.notify();
		}
	}

	private redoOne(): void {
		if (this.redoStack.length === 0) return;
		const entry = this.redoStack.pop();
		if (!entry) {
			return;
		}
		this.showSceneOf(entry);

		const beforeTracks = entry.ripple
			? (this.editor.scenes.getActiveSceneOrNull()?.tracks ?? null)
			: null;
		const previousSelection = this.getSelectionSnapshot();
		const before = this.editor.scenes.getActiveSceneOrNull();
		const result = entry.command.redo();
		this.applyRippleIfEnabled({ beforeTracks });
		respectLocks({ editor: this.editor, command: entry.command, before });
		const selectionOverride = this.applySelectionOverride(result);
		this.runReactors();

		this.history.push({
			command: entry.command,
			previousSelection,
			selectionOverride,
			ripple: entry.ripple,
			sceneId: entry.sceneId,
			group: entry.group,
		});
		this.editor.scenes.fitClips();
		this.notify();
	}

	private showSceneOf({ sceneId }: CommandHistoryEntry): void {
		const { scenes } = this.editor;
		if (sceneId && scenes.getScenes().some(({ id }) => id === sceneId)) scenes.show({ sceneId });
	}

	canUndo(): boolean {
		return this.history.length > 0;
	}

	canRedo(): boolean {
		return this.redoStack.length > 0;
	}

	clear(): void {
		this.history = [];
		this.redoStack = [];
		this.group = undefined;
		this.era++;
		this.notify();
	}

	private notify(): void {
		for (const listener of this.listeners) listener();
	}

	private getSelectionSnapshot(): EditorSelectionSnapshot {
		return this.editor.selection.getSnapshot();
	}

	private applySelectionOverride(
		result: CommandResult | undefined,
	): EditorSelectionSnapshot | undefined {
		if (!result?.selection) {
			return undefined;
		}
		return this.editor.selection.applySelectionPatch({
			patch: result.selection,
		});
	}

	private runReactors(): void {
		for (const reactor of this.reactors) {
			reactor();
		}
	}

	private applyRippleIfEnabled({
		beforeTracks,
	}: {
		beforeTracks: SceneTracks | null;
	}): void {
		if (!beforeTracks) {
			return;
		}

		const afterTracks = this.editor.scenes.getActiveSceneOrNull()?.tracks;
		if (!afterTracks) {
			return;
		}
		const adjustments = computeRippleAdjustments({
			beforeTracks,
			afterTracks,
		});
		if (adjustments.length === 0) {
			return;
		}

		const tracksWithRipple = applyRippleAdjustments({
			tracks: afterTracks,
			adjustments,
		});
		this.editor.timeline.updateTracks(tracksWithRipple);
	}
}
