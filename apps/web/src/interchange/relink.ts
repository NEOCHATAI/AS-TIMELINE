// Finds which of the user's files each clip in an imported timeline means.
// Only names, lengths and folder names are compared; no path is ever opened.

import { fileExtension, fileStem, baseName, splitPath, mediaKindFromName } from "./paths";
import { framesToTicks, ticksPerFrame, timebaseOf } from "./time";
import {
	TICKS_PER_SECOND,
	type ExchangeMedia,
	type ExchangeMediaKind,
	type ExchangeTimeline,
} from "./types";
import { plural, type Warnings } from "./warnings";

/** Something a clip could be linked to: project media, or a file just picked. */
export interface RelinkCandidate {
	id: string;
	name: string;
	kind: ExchangeMediaKind | null;
	/** Ticks. Unknown for files that haven't been read yet. */
	duration?: number;
	/** Folders above the file, when a whole folder was picked. */
	path?: string;
}

export type MatchedBy = "name and length" | "name" | "similar name";

export interface MediaMatch {
	mediaId: string;
	candidateId: string;
	by: MatchedBy;
}

export interface RelinkResult {
	matched: MediaMatch[];
	missing: ExchangeMedia[];
}

const DURATION_TOLERANCE = TICKS_PER_SECOND / 4;

const normal = (name: string) => name.normalize("NFC").trim().toLowerCase();

/** Editors rename copies: "clip (1)", "clip copy", "clip_1.new.01". */
const looseStem = (name: string) =>
	normal(fileStem(name))
		.replace(/\s*(?:\(\d+\)|- copy(?: \(\d+\))?|copy(?: \d+)?)$/, "")
		.replace(/\.new\.\d+$/, "")
		.replace(/[\s._-]+/g, " ")
		.trim();

const kindsAgree = (media: ExchangeMedia, candidate: RelinkCandidate) => {
	if (!candidate.kind || candidate.kind === media.kind) return true;
	// Sound may come from a video file, and a picture-only name may be a guess.
	if (media.kind === "audio") return candidate.kind === "video";
	return mediaKindFromName(media.path ?? media.name) === null;
};

/** How many trailing folders two paths share, "A001/clip.mov" being two. */
function sharedPath(a: string | undefined, b: string | undefined): number {
	if (!a || !b) return 0;
	const left = splitPath(normal(a)).reverse();
	const right = splitPath(normal(b)).reverse();
	let count = 0;
	while (count < left.length && left[count] === right[count]) count++;
	return count;
}

export function relinkMedia({
	media,
	candidates,
}: {
	media: ExchangeMedia[];
	candidates: RelinkCandidate[];
}): RelinkResult {
	const matched: MediaMatch[] = [];
	const missing: ExchangeMedia[] = [];
	for (const item of media) {
		const names = new Set([normal(item.name), ...(item.path ? [normal(baseName(item.path))] : [])]);
		const stems = new Set([...names].map(looseStem));
		const usable = candidates.filter((candidate) => kindsAgree(item, candidate));
		const sameLength = ({ duration }: RelinkCandidate) =>
			item.duration !== undefined &&
			duration !== undefined &&
			Math.abs(duration - item.duration) <= DURATION_TOLERANCE;
		const best = (options: RelinkCandidate[]) =>
			options.toSorted(
				(a, b) =>
					Number(sameLength(b)) - Number(sameLength(a)) ||
					sharedPath(item.path, b.path) - sharedPath(item.path, a.path) ||
					Number(b.kind === item.kind) - Number(a.kind === item.kind),
			)[0];

		const exact = best(usable.filter(({ name }) => names.has(normal(name))));
		if (exact) {
			matched.push({
				mediaId: item.id,
				candidateId: exact.id,
				by: sameLength(exact) ? "name and length" : "name",
			});
			continue;
		}
		const similar = usable.filter(({ name }) => stems.has(looseStem(name)));
		const close = best(similar);
		if (close && looseStem(item.name)) {
			matched.push({ mediaId: item.id, candidateId: close.id, by: "similar name" });
			continue;
		}
		missing.push(item);
	}
	return { matched, missing };
}

export const candidateFromFile = ({ file, id }: { file: File; id: string }): RelinkCandidate => ({
	id,
	name: file.name,
	kind: mediaKindFromName(file.name) ?? kindFromMime(file.type),
	path: file.webkitRelativePath || undefined,
});

function kindFromMime(type: string): ExchangeMediaKind | null {
	const [kind] = type.split("/");
	return kind === "video" || kind === "audio" || kind === "image" ? kind : null;
}

export const looksLikeMedia = (file: File) =>
	(mediaKindFromName(file.name) ?? kindFromMime(file.type)) !== null && fileExtension(file.name) !== "";

/**
 * EDLs count source time from the timecode inside each file, which they never
 * state. Works out where each file begins so clips show the right moment.
 */
export function settleSourceTimes({
	timeline,
	durations,
	warnings,
}: {
	timeline: ExchangeTimeline;
	/** Known file lengths in ticks, by media id. */
	durations: Map<string, number>;
	warnings: Warnings;
}): ExchangeTimeline {
	const { rate } = timeline;
	const second = framesToTicks(timebaseOf(rate), rate);
	const starts = new Map<string, number>();
	for (const item of timeline.media) {
		if (item.timecodeStart !== undefined) continue;
		const clips = timeline.tracks.flatMap((track) =>
			track.clips.filter(({ mediaId }) => mediaId === item.id),
		);
		if (clips.length === 0 || item.kind === "image") continue;
		const first = Math.min(...clips.map(({ sourceStart }) => sourceStart));
		const last = Math.max(...clips.map((clip) => clip.sourceStart + clip.duration * clip.speed));
		const length = durations.get(item.id) ?? item.duration;
		const floorTo = (unit: number) => Math.floor(first / unit) * unit;
		const fits = (start: number) =>
			length === undefined || last - start <= length + ticksPerFrame(rate) * 2;
		const options =
			length === undefined && first < second * 3600
				? [0]
				: [...(length === undefined ? [] : [0]), floorTo(second * 3600), floorTo(second * 60), floorTo(second), first];
		starts.set(item.id, options.find(fits) ?? first);
	}
	const guessed = [...starts.values()].filter((start) => start > 0).length;
	if (guessed > 0) {
		warnings.add(
			`The file doesn't say what timecode ${plural(guessed, "source file")} ${guessed === 1 ? "starts" : "start"} at, so the exact moment shown was worked out. Check those clips.`,
		);
	}
	if (starts.size === 0) return timeline;
	return {
		...timeline,
		media: timeline.media.map((item) =>
			starts.has(item.id) ? { ...item, timecodeStart: starts.get(item.id) } : item,
		),
		tracks: timeline.tracks.map((track) => ({
			...track,
			clips: track.clips.map((clip) => {
				const start = clip.mediaId ? starts.get(clip.mediaId) : undefined;
				return start ? { ...clip, sourceStart: Math.round(Math.max(0, clip.sourceStart - start)) } : clip;
			}),
		})),
	};
}
