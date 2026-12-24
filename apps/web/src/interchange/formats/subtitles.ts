// SRT and WebVTT captions, and chapter lists for YouTube.

import { secondsToTicks, ticksToSeconds } from "../time";
import {
	createClip,
	createTrack,
	ExchangeError,
	timelineDuration,
	type ExchangeClip,
	type ExchangeMarker,
	type ExchangeRate,
	type ExchangeTimeline,
} from "../types";
import { plural, wasWere, type Warnings } from "../warnings";
import { createIds } from "./shared";

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

function timestamp(ticks: number, separator: "," | "."): string {
	const total = Math.round(ticksToSeconds(Math.max(0, ticks)) * 1000);
	const seconds = Math.floor(total / 1000);
	return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}${separator}${pad(total % 1000, 3)}`;
}

/**
 * Caption tracks if there are any, otherwise every title. The app names caption
 * clips "Caption 1", "Caption 2" and so on.
 */
export function captionClips(timeline: ExchangeTimeline): ExchangeClip[] {
	const titles = timeline.tracks
		.filter((track) => track.kind === "video" && track.enabled)
		.map((track) => track.clips.filter((clip) => clip.title && clip.enabled));
	const captions = titles.filter((clips) => clips.some(({ name }) => /^caption \d+$/i.test(name)));
	return (captions.length > 0 ? captions : titles)
		.flat()
		.filter((clip) => clip.title?.text.trim())
		.sort((a, b) => a.start - b.start);
}

const textLines = (clip: ExchangeClip) =>
	(clip.title?.text ?? "")
		.split(/\r\n?|\n/)
		.map((line) => line.trim())
		.filter(Boolean);

function requireCaptions(timeline: ExchangeTimeline): ExchangeClip[] {
	const clips = captionClips(timeline);
	if (clips.length === 0) {
		throw new ExchangeError("There are no captions or titles on the timeline to export.");
	}
	return clips;
}

export function writeSrt({ timeline }: { timeline: ExchangeTimeline }): string {
	return requireCaptions(timeline)
		.map((clip, index) =>
			[
				index + 1,
				`${timestamp(clip.start, ",")} --> ${timestamp(clip.start + clip.duration, ",")}`,
				...textLines(clip),
				"",
			].join("\r\n"),
		)
		.join("\r\n");
}

export function writeVtt({ timeline }: { timeline: ExchangeTimeline }): string {
	const escape = (line: string) =>
		line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
	const cues = requireCaptions(timeline).map((clip) =>
		[
			`${timestamp(clip.start, ".")} --> ${timestamp(clip.start + clip.duration, ".")}`,
			...textLines(clip).map(escape),
			"",
		].join("\n"),
	);
	return `WEBVTT\n\n${cues.join("\n")}`;
}

const TIMING =
	/^((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

function readTimestamp(text: string): number {
	const parts = text.replace(",", ".").split(":").map(Number);
	return parts.reduce((total, part) => total * 60 + part, 0);
}

const VTT_ENTITIES: Record<string, string> = {
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&nbsp;": " ",
	"&lrm;": "",
	"&rlm;": "",
};

const cleanCue = (text: string) =>
	text
		.replace(/<\/?[a-z][^>\n]*>|<\d[\d:.]*>|\{\\[^}\n]*\}/gi, "")
		.replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g, (entity) => VTT_ENTITIES[entity])
		.trim();

export function readSubtitles({
	source,
	name,
	rate,
	warnings,
}: {
	source: string;
	name: string;
	rate: ExchangeRate;
	warnings: Warnings;
}): ExchangeTimeline {
	const nextId = createIds("caption");
	const clips: ExchangeClip[] = [];
	let skipped = 0;
	const blocks = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/);
	for (const block of blocks) {
		const rows = block.split("\n");
		const at = rows.findIndex((row) => row.includes("-->"));
		if (at < 0) continue;
		const timing = TIMING.exec(rows[at].trim());
		const text = cleanCue(rows.slice(at + 1).join("\n"));
		const start = timing ? readTimestamp(timing[1]) : Number.NaN;
		const end = timing ? readTimestamp(timing[2]) : Number.NaN;
		if (!text || !(end > start)) {
			skipped++;
			continue;
		}
		clips.push(
			createClip({
				id: nextId(),
				name: `Caption ${clips.length + 1}`,
				start: secondsToTicks(start),
				duration: secondsToTicks(end) - secondsToTicks(start),
				title: { text },
			}),
		);
	}
	if (skipped > 0) {
		warnings.add(`${plural(skipped, "caption")} ${wasWere(skipped)} skipped: no text, or times that make no sense.`);
	}
	if (clips.length === 0) throw new ExchangeError("No captions were found in this file.");
	return {
		name,
		rate,
		dropFrame: false,
		startTimecode: 0,
		tracks: [createTrack({ id: "track-1", kind: "video", name: "Captions", clips })],
		markers: [],
		media: [],
	};
}

const chapterTime = (seconds: number, long: boolean) => {
	const minutes = Math.floor(seconds / 60) % 60;
	return long
		? `${Math.floor(seconds / 3600)}:${pad(minutes)}:${pad(seconds % 60)}`
		: `${minutes}:${pad(seconds % 60)}`;
};

const MIN_CHAPTERS = 3;
const MIN_CHAPTER_SECONDS = 10;

/** YouTube reads chapters from the description: one "0:00 Title" per line. */
export function writeChapters({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): string {
	const named = timeline.markers.toSorted((a, b) => a.time - b.time);
	if (named.length === 0) {
		throw new ExchangeError("There are no markers on the timeline. Add one where each chapter starts.");
	}
	const label = (marker: ExchangeMarker, index: number) =>
		(marker.name || marker.note || `Chapter ${index + 1}`).replace(/\s+/g, " ").trim();
	const chapters = named.map((marker, index) => ({
		seconds: Math.floor(ticksToSeconds(marker.time)),
		title: label(marker, index),
	}));
	if (chapters[0].seconds > 0) {
		chapters.unshift({ seconds: 0, title: "Intro" });
		warnings.add('YouTube needs a chapter at 0:00, so "Intro" was added.');
	}
	const total = ticksToSeconds(timelineDuration(timeline));
	const isShort = chapters.some(
		({ seconds }, index) => (chapters[index + 1]?.seconds ?? total) - seconds < MIN_CHAPTER_SECONDS,
	);
	if (chapters.length < MIN_CHAPTERS) {
		warnings.add("YouTube only shows chapters when there are at least three.");
	}
	if (isShort) {
		warnings.add("YouTube ignores chapters shorter than 10 seconds, and at least one is.");
	}
	const long = Math.max(total, chapters[chapters.length - 1].seconds) >= 3600;
	return `${chapters.map(({ seconds, title }) => `${chapterTime(seconds, long)} ${title}`).join("\n")}\n`;
}
