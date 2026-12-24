// A whole project in one file (.astimeline): a zip with project.json and the
// media it uses. Pure: the app layer decides where the bytes go.

import type { MatteFile } from "@/cutout/types";
import type { MediaCredit, SerializedProject } from "@/services/storage/types";
import { readCredit } from "@/stock/credits";
import { fileExtension } from "../paths";
import { ExchangeError } from "../types";
import { plural, wasWere, type Warnings } from "../warnings";
import { openZip, type ZipEntry } from "./zip-reader";
import { createZipWriter, type ByteSink } from "./zip-writer";

export const PACKAGE_EXTENSION = "astimeline";
export const PACKAGE_MIME = "application/zip";
const PACKAGE_KIND = "as-timeline-project";
const PACKAGE_VERSION = 1;
const PROJECT_FILE = "project.json";
const MAX_MEDIA = 20_000;
const MAX_MATTES = 500;

export interface PackageMedia {
	id: string;
	name: string;
	type: "video" | "audio" | "image";
	width?: number;
	height?: number;
	/** Seconds, like the project's own media records. */
	duration?: number;
	thumbnailUrl?: string;
	lastModified?: number;
	/** Who made it, for the credits. */
	credit?: MediaCredit;
}

/** A look from an installed pack. Only its name travels, not the pack. */
export interface PackageLook {
	type: string;
	name: string;
	source: string;
}

type MatteInfo = Omit<MatteFile, "file">;

interface PackageManifest {
	kind: typeof PACKAGE_KIND;
	version: number;
	project: unknown;
	media: Array<PackageMedia & { path: string; mimeType: string; mattes?: Array<MatteInfo & { path: string }> }>;
	looks?: PackageLook[];
}

export interface PackageContents {
	/** As it was saved, possibly by an older version of the app. */
	project: Record<string, unknown>;
	media: Array<{ info: PackageMedia; file: File; mattes?: MatteFile[] }>;
	looks: PackageLook[];
}

/** A file name every system accepts, short enough for Windows. */
export function safeFileName(name: string): string {
	const cleaned = [...name.normalize("NFC")]
		.map((character) => (character < " " || '<>:"/\\|?*'.includes(character) ? "_" : character))
		.join("")
		.replace(/^\.+/, "")
		.replace(/[. ]+$/, "");
	const extension = fileExtension(cleaned);
	const stem = extension ? cleaned.slice(0, -extension.length - 1) : cleaned;
	const safeStem = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? `_${stem}` : stem;
	return `${safeStem.slice(0, 100) || "file"}${extension ? `.${extension}` : ""}`;
}

/** Gives every file its own name, so two "clip.mp4" don't collide. */
export function uniqueNames(names: string[]): string[] {
	const taken = new Set<string>();
	return names.map((name) => {
		const safe = safeFileName(name);
		const extension = fileExtension(safe);
		const stem = extension ? safe.slice(0, -extension.length - 1) : safe;
		let candidate = safe;
		for (let index = 2; taken.has(candidate.toLowerCase()); index++) {
			candidate = `${stem} (${index})${extension ? `.${extension}` : ""}`;
		}
		taken.add(candidate.toLowerCase());
		return candidate;
	});
}

export interface PackageProgress {
	doneBytes: number;
	totalBytes: number;
}

export async function writeProjectPackage({
	sink,
	project,
	media,
	looks = [],
	onProgress,
	signal,
}: {
	sink: ByteSink;
	project: SerializedProject | object;
	media: Array<{ info: PackageMedia; file: File; mattes?: MatteFile[] }>;
	looks?: PackageLook[];
	onProgress?: (progress: PackageProgress) => void;
	signal?: AbortSignal;
}): Promise<{ size: number }> {
	const zip = createZipWriter({ sink });
	const names = uniqueNames(media.map(({ info }) => info.name));
	const matteName = (id: string) => `cutouts/${id}.mp4`;
	const manifest: PackageManifest = {
		kind: PACKAGE_KIND,
		version: PACKAGE_VERSION,
		project,
		media: media.map(({ info, file, mattes }, index) => ({
			...info,
			path: `media/${names[index]}`,
			mimeType: file.type,
			mattes: mattes?.map(({ id, model, from, to }) => ({ id, model, from, to, path: matteName(id) })),
		})),
		looks,
	};
	const files = media.flatMap(({ file, mattes = [] }, index) => [
		{ name: `media/${names[index]}`, file },
		...mattes.map((matte) => ({ name: matteName(matte.id), file: matte.file })),
	]);
	const totalBytes = files.reduce((sum, { file }) => sum + file.size, 0);
	let doneBytes = 0;
	await zip.add({
		name: PROJECT_FILE,
		// Decoded sound is a cache of the media files, and can't be saved anyway.
		data: JSON.stringify(manifest, (key, value) => (key === "buffer" ? undefined : value)),
		signal,
	});
	for (const { name, file } of files) {
		await zip.add({
			name,
			data: file,
			modified: new Date(file.lastModified),
			signal,
			onBytes: (count) => {
				doneBytes += count;
				onProgress?.({ doneBytes, totalBytes });
			},
		});
	}
	return zip.finish();
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const optionalNumber = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

function readMediaInfo(value: unknown): (PackageMedia & { path: string; mimeType: string }) | null {
	if (!isRecord(value)) return null;
	const { id, name, type, path, mimeType, thumbnailUrl } = value;
	// Ids become file names in the app's storage, so only plain ones pass.
	if (typeof id !== "string" || !/^[\w-]{1,100}$/.test(id)) return null;
	if (typeof name !== "string" || typeof path !== "string") return null;
	if (type !== "video" && type !== "audio" && type !== "image") return null;
	return {
		id,
		name,
		type,
		path,
		mimeType: typeof mimeType === "string" && /^(?:video|audio|image)\/[\w.+-]+$/.test(mimeType) ? mimeType : "",
		width: optionalNumber(value.width),
		height: optionalNumber(value.height),
		duration: optionalNumber(value.duration),
		lastModified: optionalNumber(value.lastModified),
		thumbnailUrl:
			typeof thumbnailUrl === "string" && /^data:image\/(?:png|jpeg|webp);/.test(thumbnailUrl)
				? thumbnailUrl
				: undefined,
		credit: readCredit({ value: value.credit }),
	};
}

/** The cut-outs of a file that are really in the package. */
async function readMattes({ value, byPath }: { value: unknown; byPath: Map<string, ZipEntry> }): Promise<MatteFile[]> {
	const mattes: MatteFile[] = [];
	for (const item of Array.isArray(value) ? value.slice(0, MAX_MATTES).filter(isRecord) : []) {
		const { id, model, path } = item;
		const [from, to] = [optionalNumber(item.from), optionalNumber(item.to)];
		// Like the ids of media, these become file names.
		if (typeof id !== "string" || !/^cutout-[\w-]{1,80}$/.test(id) || mattes.some((matte) => matte.id === id)) continue;
		if ((model !== "people" && model !== "anything") || from === undefined || to === undefined || to <= from) continue;
		const entry = typeof path === "string" ? byPath.get(path) : undefined;
		if (!entry) continue;
		const type = "video/mp4";
		mattes.push({ id, model, from, to, file: new File([await entry.open({ type })], `${id}.mp4`, { type }) });
	}
	return mattes;
}

export const isProjectPackage = (entries: ZipEntry[]) => entries.some(({ path }) => path === PROJECT_FILE);

export async function readProjectPackage({
	file,
	warnings,
}: {
	file: Blob;
	warnings: Warnings;
}): Promise<PackageContents> {
	const entries = await openZip(file);
	const byPath = new Map(entries.map((entry) => [entry.path, entry]));
	const source = await byPath.get(PROJECT_FILE)?.text();
	if (source === undefined) throw new ExchangeError("This file isn't an AS: TIMELINE project.");
	let manifest: unknown;
	try {
		manifest = JSON.parse(source);
	} catch {
		throw new ExchangeError("The project inside this file is damaged.");
	}
	if (!isRecord(manifest) || manifest.kind !== PACKAGE_KIND || !isRecord(manifest.project)) {
		throw new ExchangeError("This file isn't an AS: TIMELINE project.");
	}
	if (typeof manifest.version !== "number" || manifest.version > PACKAGE_VERSION) {
		throw new ExchangeError("This project was saved by a newer version of AS: TIMELINE. Update the app to open it.");
	}
	const listed = Array.isArray(manifest.media) ? manifest.media : [];
	if (listed.length > MAX_MEDIA) throw new ExchangeError("The project inside this file is damaged.");

	const media: PackageContents["media"] = [];
	const ids = new Set<string>();
	for (const item of listed) {
		const info = readMediaInfo(item);
		const entry = info && byPath.get(info.path);
		if (!info || !entry || ids.has(info.id)) {
			warnings.count({
				key: "package-media",
				describe: ({ count }) => `${plural(count, "file")} ${wasWere(count)} missing from the package.`,
			});
			continue;
		}
		ids.add(info.id);
		const { path: _path, mimeType, ...kept } = info;
		const blob = await entry.open({ type: mimeType });
		const mattes = await readMattes({ value: item.mattes, byPath });
		media.push({
			...(mattes.length > 0 && { mattes }),
			info: kept,
			file: new File([blob], info.name, { type: mimeType, lastModified: info.lastModified }),
		});
	}
	const looks = (Array.isArray(manifest.looks) ? manifest.looks : [])
		.filter(isRecord)
		.filter(
			(look): look is Record<string, unknown> & PackageLook =>
				typeof look.type === "string" && typeof look.name === "string" && typeof look.source === "string",
		)
		.map(({ type, name, source: from }) => ({ type, name, source: from }));
	return { project: manifest.project, media, looks };
}
