// Installed items live in their own IndexedDB database, apart from projects.

import { IndexedDBAdapter } from "@/services/storage/indexeddb-adapter";
import type { PackItem } from "./types";

const adapter = new IndexedDBAdapter<PackItem>({ dbName: "video-editor-packs", storeName: "items" });

const isItem = (value: unknown): value is PackItem => {
	const item = value as Partial<PackItem> | null;
	return (
		typeof item === "object" &&
		item !== null &&
		item.version === 1 &&
		typeof item.type === "string" &&
		typeof item.name === "string" &&
		(item.kind === "effect" || item.kind === "transition") &&
		Array.isArray(item.params) &&
		(typeof item.lut === "string" || typeof item.shader?.fragment === "string")
	);
};

export async function loadStoredItems(): Promise<PackItem[]> {
	if (typeof indexedDB === "undefined") return [];
	return (await adapter.getAll()).filter(isItem);
}

export const storeItem = (item: PackItem) => adapter.set({ key: item.type, value: item });
export const removeStoredItem = (type: string) => adapter.remove(type);
