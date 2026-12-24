// Fonts people add themselves, from a file or inside a pack. Kept on this
// computer and loaded when the app starts.

import { IndexedDBAdapter } from "@/services/storage/indexeddb-adapter";
import { readFontFacts, type FontFacts } from "./font-names";

interface StoredFont extends FontFacts {
	id: string;
	fileName: string;
	bytes: ArrayBuffer;
}

const MAX_FONT_BYTES = 40 * 1024 * 1024;

const adapter = new IndexedDBAdapter<StoredFont>({ dbName: "video-editor-fonts", storeName: "fonts" });
const loaded = new Map<string, { font: Omit<StoredFont, "bytes">; face: FontFace }>();
const listeners = new Set<() => void>();
let families: readonly string[] = [];
let loading: Promise<void> | null = null;

function changed(): void {
	families = [...new Set([...loaded.values()].map(({ font }) => font.family))].sort((a, b) => a.localeCompare(b));
	for (const listener of listeners) listener();
}

async function activate({ bytes, ...font }: StoredFont): Promise<void> {
	const face = new FontFace(font.family, bytes, {
		weight: font.weights ? `${font.weights[0]} ${font.weights[1]}` : String(font.weight),
		style: font.isItalic ? "italic" : "normal",
	});
	await face.load();
	const earlier = loaded.get(font.id);
	if (earlier) document.fonts.delete(earlier.face);
	document.fonts.add(face);
	loaded.set(font.id, { font, face });
}

/** Loads the stored fonts, once. A damaged one is skipped. */
export function loadMyFonts(): Promise<void> {
	if (typeof indexedDB === "undefined") return Promise.resolve();
	loading ??= adapter
		.getAll()
		.then((fonts) => Promise.allSettled(fonts.map(activate)))
		.then((results) => {
			for (const result of results) if (result.status === "rejected") console.warn("A font couldn't be loaded", result.reason);
			changed();
		})
		.catch((error) => console.warn("Your fonts couldn't be read", error));
	return loading;
}

export const listMyFonts = (): readonly string[] => families;
export const isMyFont = (family: string): boolean => families.includes(family);

export function subscribeMyFonts(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export async function installFonts(files: readonly File[]): Promise<{ families: string[]; failed: Array<{ name: string; reason: string }> }> {
	await loadMyFonts();
	const added = new Set<string>();
	const failed: Array<{ name: string; reason: string }> = [];
	for (const file of files) {
		try {
			if (file.size > MAX_FONT_BYTES) throw new Error("it is too big for a font");
			const bytes = await file.arrayBuffer();
			const facts = readFontFacts({ bytes, fileName: file.name });
			const font: StoredFont = {
				...facts,
				id: `${facts.family}|${facts.weights ? facts.weights.join("-") : facts.weight}|${facts.isItalic ? "italic" : "normal"}`,
				fileName: file.name,
				bytes,
			};
			// The browser takes the buffer it is given apart, so it gets its own copy.
			await activate({ ...font, bytes: bytes.slice(0) });
			await adapter.set({ key: font.id, value: font });
			added.add(font.family);
		} catch (error) {
			console.warn("Font not added", file.name, error);
			failed.push({ name: file.name, reason: error instanceof Error && /too big/.test(error.message) ? error.message : "it isn't a font this app can read" });
		}
	}
	changed();
	return { families: [...added], failed };
}

export async function removeMyFont(family: string): Promise<void> {
	for (const [id, { font, face }] of loaded) {
		if (font.family !== family) continue;
		await adapter.remove(id);
		document.fonts.delete(face);
		loaded.delete(id);
	}
	changed();
}
