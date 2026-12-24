import type { EditorCore } from "@/core";
import { toast } from "sonner";
import type { MatteFile } from "@/cutout/types";
import type { MediaAsset } from "@/media/types";
import { createMediaList } from "@/nested/media";
import { storageService } from "@/services/storage/service";
import { generateUUID } from "@/utils/id";
import { videoCache } from "@/services/video-cache/service";
import { waveformCache } from "@/services/waveform-cache/service";
import { BatchCommand, RemoveMediaAssetCommand } from "@/commands";

export class MediaManager {
	private assets: MediaAsset[] = [];
	private isLoading = false;
	private readonly withTimelines = createMediaList();
	private listeners = new Set<() => void>();

	constructor(private editor: EditorCore) {}

	async addMediaAsset({
		projectId,
		asset,
	}: {
		projectId: string;
		asset: Omit<MediaAsset, "id">;
	}): Promise<MediaAsset | null> {
		const newAsset: MediaAsset = {
			...asset,
			id: generateUUID(),
		};

		this.assets = [...this.assets, newAsset];
		this.notify();

		try {
			await storageService.saveMediaAsset({ projectId, mediaAsset: newAsset });
			this.editor.project.ratchetFpsForImportedMedia({
				importedAssets: [newAsset],
			});
			return newAsset;
		} catch (error) {
			console.error("Failed to save media asset:", error);
			this.assets = this.assets.filter((asset) => asset.id !== newAsset.id);
			this.notify();

			if (storageService.isQuotaExceededError({ error })) {
				toast.error("Not enough browser storage", {
					description: error instanceof Error ? error.message : undefined,
				});
			}

			return null;
		}
	}

	/** Keeps a cut-out with its file, so every clip of it can use it. */
	async addMatte({ mediaId, matte }: { mediaId: string; matte: MatteFile }): Promise<void> {
		await this.addExtra({ mediaId, name: matte.id, change: ({ mattes = [] }) => ({ mattes: [...mattes, matte] }) });
	}

	/** Keeps a light copy with its file. It has to be the one written to `openProxyFile`. */
	async setProxy({ mediaId, proxy }: { mediaId: string; proxy: File }): Promise<void> {
		await this.addExtra({ mediaId, name: "proxy", change: () => ({ proxy }), isStored: true });
	}

	private async addExtra({
		mediaId,
		name,
		change,
		isStored,
	}: {
		mediaId: string;
		name: string;
		change: (asset: MediaAsset) => Partial<MediaAsset>;
		isStored?: boolean;
	}): Promise<void> {
		const asset = this.assets.find(({ id }) => id === mediaId);
		const project = this.editor.project.getActiveOrNull();
		if (!asset || !project) throw new Error("The video isn't in this project any more.");
		const mediaAsset = { ...asset, ...change(asset) };
		// Shown first: two of these at once would otherwise drop each other's.
		this.assets = this.assets.map((other) => (other === asset ? mediaAsset : other));
		this.notify();
		await storageService.saveMediaAsset({ projectId: project.metadata.id, mediaAsset, onlyExtra: name, isExtraStored: isStored });
	}

	removeMediaAsset({ projectId, id }: { projectId: string; id: string }): void {
		this.removeMediaAssets({ projectId, ids: [id] });
	}

	removeMediaAssets({
		projectId,
		ids,
	}: {
		projectId: string;
		ids: string[];
	}): void {
		const uniqueIds = [...new Set(ids)];
		if (uniqueIds.length === 0) {
			return;
		}

		const command =
			uniqueIds.length === 1
				? new RemoveMediaAssetCommand({
						projectId,
						assetId: uniqueIds[0],
					})
				: new BatchCommand(
						uniqueIds.map((id) =>
							new RemoveMediaAssetCommand({
								projectId,
								assetId: id,
							}),
						),
					);

		this.editor.command.execute({ command });
	}

	async loadProjectMedia({ projectId }: { projectId: string }): Promise<void> {
		this.isLoading = true;
		this.notify();

		try {
			await storageService.purgeRemovedMedia({ projectId }).catch((error) => {
				console.warn("Deleted media is still stored:", error);
			});
			const mediaAssets = await storageService.loadAllMediaAssets({
				projectId,
			});
			this.assets = mediaAssets;
			this.notify();
		} catch (error) {
			console.error("Failed to load media assets:", error);
		} finally {
			this.isLoading = false;
			this.notify();
		}
	}

	async clearProjectMedia({ projectId }: { projectId: string }): Promise<void> {
		waveformCache.clearAll();

		this.assets.forEach((asset) => {
			if (asset.url) {
				URL.revokeObjectURL(asset.url);
			}
			if (asset.thumbnailUrl) {
				URL.revokeObjectURL(asset.thumbnailUrl);
			}
		});

		const mediaIds = this.assets.map((asset) => asset.id);
		this.assets = [];
		this.notify();

		try {
			await Promise.all(
				mediaIds.map((id) =>
					storageService.deleteMediaAsset({ projectId, id }),
				),
			);
		} catch (error) {
			console.error("Failed to clear media assets from storage:", error);
		}
	}

	clearAllAssets(): void {
		videoCache.clearAll();
		waveformCache.clearAll();

		this.assets.forEach((asset) => {
			if (asset.url) {
				URL.revokeObjectURL(asset.url);
			}
			if (asset.thumbnailUrl) {
				URL.revokeObjectURL(asset.thumbnailUrl);
			}
		});

		this.assets = [];
		this.notify();
	}

	/** The project's files, and its timelines that can be clips of others. */
	getAssets(): MediaAsset[] {
		return this.withTimelines({
			files: this.assets,
			scenes: this.editor.scenes.getScenes(),
			canvas: this.editor.project.getActiveOrNull()?.settings.canvasSize,
		});
	}

	setAssets({ assets }: { assets: MediaAsset[] }): void {
		this.assets = assets.filter(({ nested }) => !nested);
		this.notify();
	}

	isLoadingMedia(): boolean {
		return this.isLoading;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		this.listeners.forEach((fn) => {
			fn();
		});
	}
}
