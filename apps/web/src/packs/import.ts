// The one door for files made for other tools. Shaders and tables become
// effects and transitions; files that belong to someone else are handed back.

import { looksLikeHald, haldSteps, LUT_EXTENSIONS, parseHald, parseLutText } from "@/effects/color/lut-formats";
import { encodeLut, type ParsedLut } from "@/effects/color/cube-lut";
import { installItems } from "./catalog";
import { looksLikeDctl, parseDctl } from "./dctl";
import { fingerprint, slugify, titleCase } from "./glsl";
import { looksLikeGlTransition, parseGlTransition } from "./gl-transition";
import { looksLikeIsf, parseIsf } from "./isf";
import { probeItem } from "./probe";
import { PackError, type PackItem, type PackKind } from "./types";
import { openZip } from "./zip";

export interface ImportResult {
	installed: Array<{ type: string; kind: PackKind; name: string; file: string }>;
	failed: Array<{ name: string; reason: string }>;
	/** Fonts, media, Lottie, subtitles ...: not effects, for the caller to handle. */
	other: File[];
}

const MAX_SHADER_BYTES = 1024 * 1024;
const MAX_LUT_BYTES = 80 * 1024 * 1024;
const MAX_HALD_BYTES = 40 * 1024 * 1024;

const SHADER_TYPES = new Set(["fs", "isf", "glsl", "frag", "dctl"]);
const LUT_TYPES = new Set<string>(LUT_EXTENSIONS);
const MEDIA_TYPES: Record<string, string> = {
	ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
	mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
	mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
	png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp",
	json: "application/json", lottie: "application/zip",
	srt: "application/x-subrip", vtt: "text/vtt", ass: "text/x-ssa", ssa: "text/x-ssa",
};
/** Formats people will try that only work in the app they were made for. */
const LOCKED_TYPES: Record<string, string> = {
	dctle: "it is an encrypted DCTL, which only DaVinci Resolve can open",
	drfx: "it is a DaVinci Resolve Fusion bundle, which only runs inside Resolve",
	setting: "it is a Fusion macro, which only runs inside DaVinci Resolve or Fusion",
	drx: "it is a DaVinci Resolve still, which only Resolve can read",
	ffx: "it is an After Effects preset, which only runs inside After Effects",
	aex: "it is a compiled After Effects plug-in",
	aep: "it is an After Effects project; render it to video first",
	mogrt: "it is a Motion Graphics template, which only runs inside Premiere Pro",
	prfpset: "it is a Premiere Pro preset, which only runs inside Premiere Pro",
	ofx: "it is a compiled OpenFX plug-in",
	jsx: "it is an After Effects script, and this app never runs scripts from packs",
};

interface PackFile {
	path: string;
	size: number;
	bytes(): Promise<Uint8Array<ArrayBuffer>>;
	/** The original, when it was dropped in as is. */
	file?: File;
	/** What to call its source in the catalogue. */
	from: string;
	inZip: boolean;
}

const extension = (path: string) => (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? "").toLowerCase();
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const isJunk = (path: string) => path.startsWith("__MACOSX/") || baseName(path).startsWith(".");
const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function readableReason(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	return message.slice(0, 240) || "it couldn't be read";
}

/** The licence a pack says it has, when it is one of the usual ones. */
function recognizeLicence(text: string): string | undefined {
	const known: Array<[RegExp, string]> = [
		[/creative commons zero|\bCC0\b|public domain/i, "CC0"],
		[/\bCC[- ]BY[- ]NC/i, "CC BY-NC"],
		[/\bCC[- ]BY[- ]SA/i, "CC BY-SA"],
		[/\bCC[- ]BY\b/i, "CC BY"],
		[/apache license/i, "Apache-2.0"],
		[/GNU AFFERO/i, "AGPL"],
		[/GNU LESSER/i, "LGPL"],
		[/GNU GENERAL PUBLIC/i, "GPL"],
		[/mozilla public license/i, "MPL-2.0"],
		[/redistribution and use in source and binary forms/i, "BSD"],
		[/permission is hereby granted, free of charge|MIT license/i, "MIT"],
	];
	return known.find(([pattern]) => pattern.test(text))?.[1];
}

export function lutItem({ lut, path, from }: { lut: ParsedLut; path: string; from: string }): PackItem {
	const encoded = encodeLut(lut);
	const name = titleCase(baseName(path).replace(/\.[^.]+$/, ""));
	return {
		version: 1,
		type: `lut-${slugify(name)}-${fingerprint(encoded)}`,
		kind: "effect",
		format: "lut",
		name,
		category: "LUTs",
		keywords: ["lut", "look", "grade", ...name.toLowerCase().split(" ")],
		source: from,
		params: [{ key: "strength", label: "Strength", type: "number", default: 100, min: 0, max: 100, step: 1 }],
		lut: encoded,
	};
}

/** Works out what a shader file is from what is in it, not from its name. */
export function parseShaderFile({
	path,
	source,
	vertexSource,
	from,
	trusted,
}: {
	path: string;
	source: string;
	vertexSource?: string;
	from: string;
	trusted?: boolean;
}): PackItem {
	const fileName = baseName(path);
	const type = (prefix: string) => `${prefix}-${slugify(fileName.replace(/\.[^.]+$/, ""))}-${fingerprint(source + (vertexSource ?? ""))}`;
	const text = source.replace(/^\uFEFF/, "");
	if (extension(path) === "dctl" || looksLikeDctl(text)) return parseDctl({ type: type("dctl"), fileName, source: text, from, trusted });
	if (looksLikeIsf(text)) return parseIsf({ type: type("isf"), fileName, source: text, vertexSource, from, trusted });
	if (looksLikeGlTransition(text)) return parseGlTransition({ type: type("gl"), fileName, source: text, from, trusted });
	throw new PackError("it is a shader, but not an ISF file, a GL Transition or a DCTL");
}

async function readHald(file: PackFile): Promise<ParsedLut | null> {
	if (file.size > MAX_HALD_BYTES || typeof createImageBitmap === "undefined") return null;
	const bytes = await file.bytes();
	// The size is in the first 24 bytes of a PNG: skip ordinary pictures cheaply.
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length < 24 || view.getUint32(0) !== 0x89504e47 || !haldSteps(view.getUint32(16), view.getUint32(20))) return null;
	const bitmap = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: "none", premultiplyAlpha: "none" }).catch(() => null);
	if (!bitmap) return null;
	const { width, height } = bitmap;
	const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
	context?.drawImage(bitmap, 0, 0);
	bitmap.close();
	const data = context?.getImageData(0, 0, width, height).data;
	return data && looksLikeHald({ width, height, data }) ? parseHald({ width, height, data }, baseName(file.path)) : null;
}

/** Looks inside zips; everything else passes straight through. */
async function gather(files: readonly File[], failed: ImportResult["failed"]): Promise<PackFile[]> {
	const found: PackFile[] = [];
	for (const file of files) {
		const isZip = extension(file.name) === "zip";
		if (!isZip) {
			found.push({
				path: file.name,
				size: file.size,
				bytes: async () => new Uint8Array(await file.arrayBuffer()),
				file,
				from: file.name,
				inZip: false,
			});
			continue;
		}
		try {
			const from = titleCase(file.name.replace(/\.zip$/i, ""));
			const entries = await openZip(file);
			for (const entry of entries) {
				if (isJunk(entry.path)) continue;
				if (extension(entry.path) === "zip") failed.push({ name: entry.path, reason: "it is a zip inside a zip; unpack it first" });
				else found.push({ path: entry.path, size: entry.size, bytes: entry.read, from, inZip: true });
			}
		} catch (error) {
			failed.push({ name: file.name, reason: readableReason(error) });
		}
	}
	return found;
}

export async function importPackFiles(files: readonly File[]): Promise<ImportResult> {
	const result: ImportResult = { installed: [], failed: [], other: [] };
	const items: Array<{ item: PackItem; file: string }> = [];
	const all = await gather(files, result.failed);
	const read = async (file: PackFile, limit: number) => {
		if (file.size > limit) throw new PackError(`it is too big (${megabytes(file.size)}; the limit is ${megabytes(limit)})`);
		return new TextDecoder().decode(await file.bytes());
	};
	const vertexFiles = new Map(all.filter((file) => /^(vs|vert)$/.test(extension(file.path))).map((file) => [`${file.from}:${file.path.replace(/\.[^.]+$/, "")}`, file]));
	const usedVertex = new Set<PackFile>();
	const licences = new Map<string, string | undefined>();
	for (const file of all) {
		if (/^(licen[sc]e|readme|credits)(\.(txt|md))?$/i.test(baseName(file.path)) && file.inZip && !licences.get(file.from)) {
			licences.set(file.from, recognizeLicence(await read(file, MAX_SHADER_BYTES).catch(() => "")));
		}
	}

	for (const file of all) {
		const kind = extension(file.path);
		const label = file.inZip ? file.path : baseName(file.path);
		try {
			if (SHADER_TYPES.has(kind)) {
				// Two loose files belong together when only the ending differs.
				const stem = file.path.replace(/\.[^.]+$/, "");
				const vertex = file.inZip
					? vertexFiles.get(`${file.from}:${stem}`)
					: [...vertexFiles.values()].find((other) => !other.inZip && other.path.replace(/\.[^.]+$/, "") === stem);
				if (vertex) usedVertex.add(vertex);
				const parsed = parseShaderFile({
					path: file.path,
					source: await read(file, MAX_SHADER_BYTES),
					vertexSource: vertex ? await read(vertex, MAX_SHADER_BYTES) : undefined,
					from: file.from,
				});
				const item = await probeItem({ ...parsed, licence: parsed.licence ?? licences.get(file.from) });
				items.push({ item, file: label });
				// Compiling blocks; let the window draw between files.
				await breathe();
			} else if (LUT_TYPES.has(kind)) {
				const lut = parseLutText(file.path, await read(file, MAX_LUT_BYTES));
				items.push({ item: { ...lutItem({ lut, path: file.path, from: file.from }), licence: licences.get(file.from) }, file: label });
			} else if (kind in LOCKED_TYPES) {
				throw new PackError(LOCKED_TYPES[kind]);
			} else if (/^(vs|vert)$/.test(kind)) {
				continue;
			} else {
				const hald = kind === "png" ? await readHald(file) : null;
				if (hald) {
					items.push({ item: { ...lutItem({ lut: hald, path: file.path, from: file.from }), licence: licences.get(file.from) }, file: label });
				} else if (file.file) {
					result.other.push(file.file);
				} else if (kind in MEDIA_TYPES) {
					result.other.push(new File([await file.bytes()], baseName(file.path), { type: MEDIA_TYPES[kind] }));
				}
			}
		} catch (error) {
			result.failed.push({ name: label, reason: readableReason(error) });
		}
	}
	for (const vertex of vertexFiles.values()) {
		if (!usedVertex.has(vertex)) result.failed.push({ name: baseName(vertex.path), reason: "it is half of an effect; add the .fs file with the same name too" });
	}

	const unique = [...new Map(items.map((entry) => [entry.item.type, entry])).values()];
	await installItems(unique.map(({ item }) => item));
	result.installed = unique.map(({ item, file }) => ({ type: item.type, kind: item.kind, name: item.name, file }));
	return result;
}
