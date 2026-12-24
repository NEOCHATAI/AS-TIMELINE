// File text to neutral timeline. The format is found from the content, since
// Premiere, Final Cut 7 and others all just call their files ".xml".

import { looksLikeEdl, readEdl } from "./formats/edl";
import { listFcp7Sequences, readFcp7Xml } from "./formats/fcp7xml-read";
import { listFcpxmlSequences, readFcpxml } from "./formats/fcpxml-read";
import { listOtioTimelines, parseOtio, readOtio } from "./formats/otio";
import { readSubtitles } from "./formats/subtitles";
import { tidyImported } from "./normalize";
import { fileExtension, fileStem } from "./paths";
import { wholeRate } from "./time";
import {
	ExchangeError,
	type ExchangeRate,
	type ExchangeTimeline,
	type ImportFormat,
} from "./types";
import { plural, type Warnings } from "./warnings";
import { parseXml, textAt } from "./xml";

export const MAX_TEXT_BYTES = 128 * 1024 * 1024;

/** What to do instead, for files only their own program can open. */
const PROPRIETARY: Record<string, string> = {
	prproj:
		"This is a Premiere Pro project file, which only Premiere can open. In Premiere, choose File > Export > Final Cut Pro XML, then open that file here.",
	drp: "This is a DaVinci Resolve project file, which only Resolve can open. In Resolve, choose File > Export > Timeline and save as .fcpxml or .otio, then open that file here.",
	drt: "This is a DaVinci Resolve timeline file, which only Resolve can open. In Resolve, choose File > Export > Timeline and save as .fcpxml or .otio, then open that file here.",
	aaf: "AAF files can't be opened here. Export an EDL, an XML or an OTIO file from the other editor instead.",
	aep: "This is an After Effects project, which only After Effects can open. Render it to a video and import that.",
	veg: "This is a Vegas project, which only Vegas can open. In Vegas, choose File > Export and pick Final Cut Pro 7 XML, then open that file here.",
	fcpbundle:
		"This is a Final Cut Pro library. In Final Cut Pro, choose File > Export XML, then open that file here.",
};

const OLE_HEADER = "\u00d0\u00cf\u0011\u00e0";
const GZIP_HEADER = "\u001f\u008b";

/** Names the format, or null when the text isn't a timeline at all. */
export function sniffFormat(source: string): ImportFormat | null {
	const head = source.slice(0, 4096).replace(/^\uFEFF/, "").trimStart();
	if (head.startsWith("{")) return /"OTIO_SCHEMA"\s*:/.test(source) ? "otio" : null;
	if (head.startsWith("<")) {
		const body = source.slice(0, 100_000);
		if (/<fcpxml[\s>]/.test(body)) return "fcpxml";
		if (/<xmeml[\s>]/.test(body)) return "fcp7xml";
		return null;
	}
	if (/^WEBVTT(?:\s|$)/.test(head)) return "vtt";
	if (looksLikeEdl(source)) return "edl";
	if (/\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->/.test(source.slice(0, 100_000))) return "srt";
	return null;
}

/** Explains a file that can't be read, when we know what it is. */
export function explainUnreadable({ name, head }: { name: string; head: string }): string | null {
	const known = PROPRIETARY[fileExtension(name)];
	if (known) return known;
	if (head.startsWith(GZIP_HEADER)) return PROPRIETARY.prproj;
	if (head.startsWith(OLE_HEADER)) return PROPRIETARY.aaf;
	if (/^\s*</.test(head)) {
		return `"${name}" is an XML file, but not a timeline from Premiere, Resolve or Final Cut.`;
	}
	return null;
}

export interface ReadOptions {
	/** Which timeline to read when the file holds several. */
	sequenceIndex?: number;
	/** The rate to use for formats that don't state one. */
	fallbackRate?: ExchangeRate;
	/** A rate the user picked, used for EDLs even against the odds. */
	forcedRate?: ExchangeRate;
}

export interface ReadResult {
	format: ImportFormat;
	timeline: ExchangeTimeline;
	/** Names of every timeline in the file. */
	sequences: string[];
	sequenceIndex: number;
}

function pickSequence<T>({
	items,
	nameOf,
	index = 0,
	warnings,
}: {
	items: T[];
	nameOf: (item: T) => string;
	index?: number;
	warnings: Warnings;
}): { item: T; index: number; sequences: string[] } {
	if (items.length === 0) throw new ExchangeError("There is no timeline in this file.");
	const chosen = items[index] ? index : 0;
	const sequences = items.map((item, position) => nameOf(item) || `Timeline ${position + 1}`);
	if (items.length > 1) {
		warnings.add(
			`This file holds ${plural(items.length, "timeline")}; "${sequences[chosen]}" was opened.`,
		);
	}
	return { item: items[chosen], index: chosen, sequences };
}

export function readTimeline({
	source,
	fileName,
	options = {},
	warnings,
}: {
	source: string;
	fileName: string;
	options?: ReadOptions;
	warnings: Warnings;
}): ReadResult {
	if (source.length > MAX_TEXT_BYTES) {
		throw new ExchangeError("This file is too big to be a timeline.");
	}
	const format = sniffFormat(source);
	if (!format) {
		throw new ExchangeError(
			explainUnreadable({ name: fileName, head: source.slice(0, 256) }) ??
				`"${fileName}" isn't a timeline this app can read. Use an OTIO, XML, FCPXML, EDL, SRT or VTT file.`,
		);
	}
	const { sequenceIndex, fallbackRate, forcedRate } = options;
	const single = (timeline: ExchangeTimeline): ReadResult => ({
		format,
		timeline: tidyImported({ timeline, warnings }),
		sequences: [timeline.name],
		sequenceIndex: 0,
	});
	switch (format) {
		case "otio": {
			const { item, index, sequences } = pickSequence({
				items: listOtioTimelines(parseOtio(source)),
				nameOf: ({ name }) => (typeof name === "string" ? name : ""),
				index: sequenceIndex,
				warnings,
			});
			const timeline = tidyImported({ timeline: readOtio({ timeline: item, warnings }), warnings });
			return { format, timeline, sequences, sequenceIndex: index };
		}
		case "fcp7xml": {
			const root = parseXml(source);
			const { item, index, sequences } = pickSequence({
				items: listFcp7Sequences(root),
				nameOf: (node) => textAt(node, "name") ?? "",
				index: sequenceIndex,
				warnings,
			});
			const timeline = tidyImported({ timeline: readFcp7Xml({ root, sequence: item, warnings }), warnings });
			return { format, timeline, sequences, sequenceIndex: index };
		}
		case "fcpxml": {
			const root = parseXml(source);
			const { item, index, sequences } = pickSequence({
				items: listFcpxmlSequences(root),
				nameOf: ({ name }) => name,
				index: sequenceIndex,
				warnings,
			});
			const timeline = tidyImported({ timeline: readFcpxml({ root, sequence: item, warnings }), warnings });
			return { format, timeline, sequences, sequenceIndex: index };
		}
		case "edl":
			return single(readEdl({ source, fallbackRate, forcedRate, warnings }));
		case "srt":
		case "vtt":
			return single(
				readSubtitles({
					source,
					name: fileStem(fileName),
					rate: fallbackRate ?? wholeRate(30),
					warnings,
				}),
			);
	}
}
