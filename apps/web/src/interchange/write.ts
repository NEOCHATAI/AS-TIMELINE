// Neutral timeline to file text, for every format.

import { writeEdl } from "./formats/edl";
import { writeFcp7Xml } from "./formats/fcp7xml-write";
import { writeFcpxml } from "./formats/fcpxml-write";
import { writeOtio } from "./formats/otio";
import { writeChapters, writeSrt, writeVtt } from "./formats/subtitles";
import {
	centreTransitionsOnCuts,
	fitTransitionsToFootage,
	snapToFrames,
	splitOffSound,
} from "./normalize";
import { describeTransitionType } from "./transition-names";
import { requireRate } from "./time";
import type { ExchangeFormat, ExchangeTimeline } from "./types";
import { plural, type Warnings } from "./warnings";

export const FORMAT_FILES: Record<ExchangeFormat, { extension: string; mimeType: string }> = {
	otio: { extension: "otio", mimeType: "application/json" },
	fcp7xml: { extension: "xml", mimeType: "application/xml" },
	fcpxml: { extension: "fcpxml", mimeType: "application/xml" },
	edl: { extension: "edl", mimeType: "text/plain" },
	srt: { extension: "srt", mimeType: "application/x-subrip" },
	vtt: { extension: "vtt", mimeType: "text/vtt" },
	chapters: { extension: "txt", mimeType: "text/plain" },
};

function reportUnusualTransitions({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): void {
	for (const { transitions } of timeline.tracks) {
		for (const { type } of transitions) {
			if (describeTransitionType(type).standard) continue;
			warnings.count({
				key: "unusual-transitions",
				name: type.replaceAll("-", " "),
				describe: ({ count, names }) =>
					`${plural(count, "transition")} (${names}) will show as ${count === 1 ? "a cross dissolve" : "cross dissolves"} in other editors.`,
			});
		}
	}
}

export function writeTimeline({
	format,
	timeline: original,
	warnings,
}: {
	format: ExchangeFormat;
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): string {
	requireRate(original.rate);
	switch (format) {
		case "srt":
			return writeSrt({ timeline: original });
		case "vtt":
			return writeVtt({ timeline: original });
		case "chapters":
			return writeChapters({ timeline: original, warnings });
	}
	reportUnusualTransitions({ timeline: original, warnings });
	const timeline = snapToFrames({
		timeline: fitTransitionsToFootage({ timeline: original, warnings }),
		warnings,
	});
	switch (format) {
		case "otio":
			return writeOtio({
				timeline: centreTransitionsOnCuts({ timeline: splitOffSound(timeline) }),
			});
		case "fcp7xml":
			return writeFcp7Xml({
				timeline: centreTransitionsOnCuts({ timeline: splitOffSound(timeline) }),
				warnings,
			});
		case "fcpxml":
			return writeFcpxml({
				timeline: centreTransitionsOnCuts({
					timeline,
					fadesOnTrack: timeline.tracks.find(({ kind }) => kind === "video")?.id,
				}),
			});
		case "edl":
			return writeEdl({ timeline: splitOffSound(timeline), warnings });
	}
}
