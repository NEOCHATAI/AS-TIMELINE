import { buildSceneTracks, type BuiltScene, type LinkedMedia } from "./build-scene";
import type { ElementDefaults } from "./from-scene";
import { isZip, openZip } from "./package/zip-reader";
import { baseName, fileExtension, mediaKindFromName } from "./paths";
import { explainUnreadable, MAX_TEXT_BYTES, readTimeline, sniffFormat, type ReadOptions } from "./read";
import { settleSourceTimes } from "./relink";
import {
	ExchangeError,
	type ExchangeSize,
	type ExchangeTimeline,
	type ImportFormat,
} from "./types";
import { Warnings } from "./warnings";

export interface ImportedTimeline {
	timeline: ExchangeTimeline;
	warnings: string[];
	format: ImportFormat;
	fileName: string;
	/** Every timeline in the file, by name, and which one this is. */
	sequences: string[];
	sequenceIndex: number;
	/** Everything else that was picked or packed along, for relinking. */
	mediaFiles: File[];
}

const OTIOZ_TIMELINE = "content.otio";

function decodeText(bytes: Uint8Array): string {
	if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
	if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		// Older Avid and Windows tools write EDLs in the system's own encoding.
		return new TextDecoder("windows-1252").decode(bytes);
	}
}

/** An .otioz holds the timeline and its media in one zip. */
async function unpackOtioz(file: File): Promise<{ source: string; mediaFiles: File[] } | null> {
	if (!(await isZip(file))) return null;
	const entries = await openZip(file);
	const content = entries.find(({ path }) => path === OTIOZ_TIMELINE);
	if (!content) return null;
	const mediaFiles = await Promise.all(
		entries
			.filter(({ path }) => path.startsWith("media/"))
			.map(async (entry) => new File([await entry.open()], baseName(entry.path))),
	);
	return { source: await content.text(), mediaFiles };
}

interface FoundTimeline {
	source: string;
	file: File;
	mediaFiles: File[];
}

async function findTimeline(files: File[]): Promise<FoundTimeline> {
	const isMedia = (file: File) => mediaKindFromName(file.name) !== null;
	let explanation: string | null = null;
	for (const file of files.filter((item) => !isMedia(item))) {
		const others = files.filter((item) => item !== file);
		const packed = await unpackOtioz(file);
		if (packed) {
			return { source: packed.source, file, mediaFiles: [...packed.mediaFiles, ...others.filter(isMedia)] };
		}
		const head = [...new Uint8Array(await file.slice(0, 256).arrayBuffer())]
			.map((byte) => String.fromCharCode(byte))
			.join("");
		if (file.size <= MAX_TEXT_BYTES && !explainUnreadable({ name: file.name, head: "" })) {
			const source = decodeText(new Uint8Array(await file.arrayBuffer()));
			if (sniffFormat(source)) return { source, file, mediaFiles: others.filter(isMedia) };
		}
		explanation ??= explainUnreadable({ name: file.name, head });
	}
	const [first] = files.filter((item) => !isMedia(item));
	throw new ExchangeError(
		explanation ??
			(first
				? `"${first.name}" isn't a timeline this app can read. Use an OTIO, XML, FCPXML, EDL, SRT or VTT file.`
				: "No timeline file was found. Pick an OTIO, XML, FCPXML, EDL, SRT or VTT file."),
	);
}

/** Reads the timeline among the files. Nothing it points to is opened. */
export async function importTimeline({
	files,
	options,
}: {
	files: File[];
	options?: ReadOptions;
}): Promise<ImportedTimeline> {
	const { source, file, mediaFiles } = await findTimeline(files);
	const warnings = new Warnings();
	try {
		const result = readTimeline({ source, fileName: file.name, options, warnings });
		return { ...result, fileName: file.name, warnings: warnings.list(), mediaFiles };
	} catch (error) {
		if (error instanceof ExchangeError) throw error;
		console.error("[interchange] Could not read timeline", error);
		throw new ExchangeError(`"${file.name}" is damaged and can't be read.`);
	}
}

export interface PlacedTimeline extends BuiltScene {
	warnings: string[];
}

/** Turns a read timeline into the app's tracks, using the media found for it. */
export function placeTimeline({
	timeline,
	links,
	canvasSize,
	defaults,
	createId,
}: {
	timeline: ExchangeTimeline;
	links: Map<string, LinkedMedia>;
	canvasSize: ExchangeSize;
	defaults?: ElementDefaults;
	createId: () => string;
}): PlacedTimeline {
	const warnings = new Warnings();
	const durations = new Map(
		[...links].flatMap(([id, { duration }]) => (duration ? [[id, duration] as const] : [])),
	);
	const settled = settleSourceTimes({ timeline, durations, warnings });
	const built = buildSceneTracks({ timeline: settled, links, canvasSize, defaults, createId, warnings });
	return { ...built, warnings: warnings.list() };
}

export const isTimelineFileName = (name: string) =>
	["otio", "otioz", "xml", "fcpxml", "edl", "srt", "vtt"].includes(fileExtension(name));
