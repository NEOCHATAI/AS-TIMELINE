// Everything the app can put on a clip or between two: its own effects and
// transitions, the library that ships with it, and what people imported.

import { effectsRegistry } from "@/effects/registry";
import type { ParamDefinition } from "@/params";
import { getAllTransitions, getTransition, registerTransition, unregisterTransition } from "@/transitions/definitions";
import { effectFromItem, transitionFromItem } from "./definitions";
import { loadStoredItems, removeStoredItem, storeItem } from "./store";
import type { PackFormat, PackItem, PackKind } from "./types";

export type CatalogOrigin = "app" | "library" | "imported";

export interface CatalogEntry {
	type: string;
	kind: PackKind;
	name: string;
	category: string;
	keywords: string[];
	description?: string;
	/** Where it comes from: the app, a library, or the imported file. */
	source: string;
	author?: string;
	licence?: string;
	/** Ships with the app. Only the others can be uninstalled. */
	isBuiltin: boolean;
	origin: CatalogOrigin;
	format?: PackFormat;
	params: ParamDefinition[];
}

const APP_NAME = "AS: TIMELINE";
const APP_LICENCE = "MIT";
const LIBRARY_FILES = ["effects", "transitions"] as const;

const libraryItems = new Map<string, { item: PackItem; sprite: { file: string; index: number } }>();
const importedItems = new Map<string, PackItem>();
const listeners = new Set<() => void>();
let snapshot: { effects: CatalogEntry[]; transitions: CatalogEntry[] } | null = null;
let loading: Promise<void> | null = null;

function register(item: PackItem): void {
	if (item.kind === "effect") effectsRegistry.register({ key: item.type, definition: effectFromItem(item) });
	else registerTransition(transitionFromItem(item));
}

function changed(): void {
	snapshot = null;
	for (const listener of listeners) listener();
}

async function loadLibrary(): Promise<void> {
	await Promise.all(
		LIBRARY_FILES.map(async (file) => {
			const response = await fetch(`/library/${file}.json`);
			if (!response.ok) throw new Error(`library/${file}.json: ${response.status}`);
			const { items } = (await response.json()) as { items: PackItem[] };
			for (const [index, item] of items.entries()) {
				libraryItems.set(item.type, { item, sprite: { file: `/library/${file}.webp`, index } });
				register(item);
			}
		}),
	);
}

async function loadImported(): Promise<void> {
	for (const item of await loadStoredItems()) {
		importedItems.set(item.type, item);
		register(item);
	}
}

/**
 * Reads the library and the installed items, once. Nothing is compiled here;
 * shaders are built the first time they are drawn. Resolves even when a part
 * can't be read, so rendering never waits on it for good.
 */
export function loadPacks(): Promise<void> {
	loading ??= Promise.allSettled([loadLibrary(), loadImported()]).then((results) => {
		for (const result of results) {
			if (result.status === "rejected") console.warn("Part of the effects library couldn't be loaded", result.reason);
		}
		changed();
	});
	return loading;
}

const canLoad = () => typeof window !== "undefined" && typeof indexedDB !== "undefined";

/** For the renderer: a project may use items that are still being read. */
export async function packsReady(): Promise<void> {
	if (canLoad()) await loadPacks();
}

export function startLoadingPacks(): void {
	if (canLoad()) void loadPacks();
}

function describe(
	kind: PackKind,
	{ type, name, category, keywords, params, pack }: { type: string; name: string; category?: string; keywords?: string[]; params?: ParamDefinition[]; pack?: PackItem },
): CatalogEntry {
	const origin: CatalogOrigin = importedItems.has(type) ? "imported" : pack ? "library" : "app";
	return {
		type,
		kind,
		name,
		category: category ?? "Other",
		keywords: keywords ?? [],
		description: pack?.description,
		source: pack?.source ?? APP_NAME,
		author: pack ? pack.author : APP_NAME,
		licence: pack ? pack.licence : APP_LICENCE,
		isBuiltin: origin !== "imported",
		origin,
		format: pack?.format,
		params: params ?? [],
	};
}

function build() {
	snapshot ??= {
		effects: effectsRegistry.getAll().map((definition) => describe("effect", definition)),
		transitions: getAllTransitions().map((definition) => describe("transition", definition)),
	};
	return snapshot;
}

/** Same array until something is installed or removed, so React can compare it. */
export const listEffects = (): readonly CatalogEntry[] => build().effects;
export const listTransitions = (): readonly CatalogEntry[] => build().transitions;

export function findCatalogEntry(type: string): CatalogEntry | undefined {
	const { effects, transitions } = build();
	return effects.find((entry) => entry.type === type) ?? transitions.find((entry) => entry.type === type);
}

/** Calls back whenever the lists change. Returns the way to stop. */
export function subscribeCatalog(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Where an item's still picture sits in the library's sheet, if it has one. */
export const librarySprite = (type: string) => libraryItems.get(type)?.sprite;

export async function installItems(items: readonly PackItem[]): Promise<void> {
	await loadPacks();
	for (const item of items) {
		await storeItem(item);
		importedItems.set(item.type, item);
		register(item);
	}
	if (items.length > 0) changed();
}

/** Removes an imported item. Projects that use it keep it listed as missing. */
export async function uninstallItem(type: string): Promise<boolean> {
	await loadPacks();
	const item = importedItems.get(type);
	if (!item) return false;
	await removeStoredItem(type);
	importedItems.delete(type);
	if (item.kind === "effect") effectsRegistry.unregister(type);
	else unregisterTransition(type);
	changed();
	return true;
}

export interface MissingItem {
	type: string;
	kind: PackKind;
	/** Clips that use it. */
	elementIds: string[];
}

interface UsesPacks {
	id: string;
	type: string;
	effectType?: string;
	effects?: Array<{ type: string }>;
	transitionIn?: { type: string };
	transitionOut?: { type: string };
}

/** What a project uses that isn't installed. Those parts are simply not drawn. */
export function findMissingItems(tracks: { overlay: unknown[]; main: unknown; audio?: unknown[] }): MissingItem[] {
	const missing = new Map<string, MissingItem>();
	const note = (kind: PackKind, type: string | undefined, elementId: string) => {
		if (!type || (kind === "effect" ? effectsRegistry.has(type) : getTransition(type))) return;
		const entry = missing.get(`${kind}:${type}`) ?? { type, kind, elementIds: [] };
		if (!entry.elementIds.includes(elementId)) entry.elementIds.push(elementId);
		missing.set(`${kind}:${type}`, entry);
	};
	for (const track of [...tracks.overlay, tracks.main] as Array<{ elements: UsesPacks[] }>) {
		for (const element of track.elements) {
			if (element.type === "effect") note("effect", element.effectType, element.id);
			for (const effect of element.effects ?? []) note("effect", effect.type, element.id);
			note("transition", element.transitionIn?.type, element.id);
			note("transition", element.transitionOut?.type, element.id);
		}
	}
	return [...missing.values()];
}
