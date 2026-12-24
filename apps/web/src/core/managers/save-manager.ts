import { toast } from "sonner";
import type { EditorCore } from "@/core";

const FAILED_TOAST = "save-failed";
const RETRY_MS = 5000;

export type SaveState = "saved" | "saving" | "failed";

type SaveManagerOptions = {
	debounceMs?: number;
};

export class SaveManager {
	private debounceMs: number;
	private isPaused = false;
	private isSaving = false;
	private inFlight: Promise<boolean> | null = null;
	private hasPendingSave = false;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private unsubscribeHandlers: Array<() => void> = [];
	private listeners = new Set<() => void>();
	private lastState: SaveState = "saved";
	private hasFailed = false;

	constructor({
		editor,
		debounceMs = 800,
	}: {
		editor: EditorCore;
	} & SaveManagerOptions) {
		this.editor = editor;
		this.debounceMs = debounceMs;
	}

	private editor: EditorCore;

	start(): void {
		if (this.unsubscribeHandlers.length > 0) return;

		this.unsubscribeHandlers = [
			this.editor.scenes.subscribe(() => {
				this.markDirty();
			}),
			this.editor.timeline.subscribe(() => {
				this.markDirty();
			}),
		];
	}

	stop(): void {
		for (const unsubscribe of this.unsubscribeHandlers) {
			unsubscribe();
		}
		this.unsubscribeHandlers = [];
		this.clearTimer();
	}

	pause(): void {
		this.isPaused = true;
	}

	resume(): void {
		this.isPaused = false;
		if (this.hasPendingSave) {
			this.queueSave();
		}
	}

	markDirty({ force = false }: { force?: boolean } = {}): void {
		if (this.isPaused && !force) return;
		this.hasPendingSave = true;
		this.queueSave();
		this.notifyIfChanged();
	}

	async flush(): Promise<void> {
		while (this.inFlight) await this.inFlight;
		this.hasPendingSave = true;
		await this.saveNow();
	}

	/** Forget queued work, e.g. once the project has been closed. */
	discard(): void {
		this.hasPendingSave = false;
		if (this.hasFailed) toast.dismiss(FAILED_TOAST);
		this.hasFailed = false;
		this.clearTimer();
		this.notifyIfChanged();
	}

	getIsDirty(): boolean {
		return this.hasPendingSave || this.isSaving;
	}

	/** The last save didn't work, for example because the disk is full. */
	getHasFailed(): boolean {
		return this.hasFailed;
	}

	getState(): SaveState {
		if (this.hasFailed) return "failed";
		return this.getIsDirty() ? "saving" : "saved";
	}

	/** Called when the state above changes. */
	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notifyIfChanged(): void {
		const state = this.getState();
		if (state === this.lastState) return;
		this.lastState = state;
		for (const listener of this.listeners) listener();
	}

	private queueSave(): void {
		if (this.isSaving) return;
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
		}
		this.saveTimer = setTimeout(
			() => {
				void this.saveNow();
			},
			this.hasFailed ? RETRY_MS : this.debounceMs,
		);
	}

	/** What wasn't saved stays to be saved, and is tried again until it works. */
	private setHasFailed(hasFailed: boolean): void {
		if (hasFailed) this.hasPendingSave = true;
		if (hasFailed === this.hasFailed) return;
		this.hasFailed = hasFailed;
		if (!hasFailed) {
			toast.success("The project is saved again", { id: FAILED_TOAST, description: undefined, duration: 4000 });
			return;
		}
		toast.error("Couldn't save the project", {
			id: FAILED_TOAST,
			description: "The disk may be full. Make some room and leave this open: it tries again every few seconds.",
			duration: Number.POSITIVE_INFINITY,
		});
	}

	private async saveNow(): Promise<void> {
		if (this.isSaving) return;
		if (!this.hasPendingSave) return;

		const activeProject = this.editor.project.getActive();
		if (!activeProject) return;
		if (this.editor.project.getIsLoading()) return;
		if (this.editor.project.getMigrationState().isMigrating) return;

		this.isSaving = true;
		this.hasPendingSave = false;
		this.clearTimer();

		try {
			this.inFlight = this.editor.project.saveCurrentProject();
			this.setHasFailed(!(await this.inFlight));
		} finally {
			this.inFlight = null;
			this.isSaving = false;
			if (this.hasPendingSave) {
				this.queueSave();
			}
			this.notifyIfChanged();
		}
	}

	private clearTimer(): void {
		if (!this.saveTimer) return;
		clearTimeout(this.saveTimer);
		this.saveTimer = null;
	}
}
