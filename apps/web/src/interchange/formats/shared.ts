// Pieces the readers have in common.

import { mediaKindFromName } from "../paths";
import {
	clipEnd,
	createTrack,
	type ExchangeMedia,
	type ExchangeMediaKind,
	type ExchangeTimeline,
	type ExchangeTrack,
} from "../types";
import { plural, wasWere, type Warnings } from "../warnings";

export const MAX_NESTING = 4;

export function createIds(prefix: string) {
	let next = 1;
	return () => `${prefix}-${next++}`;
}

export function clampVolume(db: number): number {
	return Number.isFinite(db) ? Math.min(20, Math.max(-60, db)) : -60;
}

export const gainToDb = (gain: number) =>
	gain > 0 ? clampVolume(Math.round(20 * Math.log10(gain) * 1000) / 1000) : -60;

export const dbToGain = (db: number) => (db <= -60 ? 0 : 10 ** (db / 20));

/** One entry per file, however many clips use it. */
export class MediaPool {
	private items = new Map<string, ExchangeMedia>();
	private nextId = createIds("media");

	add({
		key,
		...media
	}: Omit<ExchangeMedia, "id" | "kind"> & {
		key: string;
		kind?: ExchangeMediaKind;
	}): ExchangeMedia {
		const existing = this.items.get(key);
		if (existing) {
			for (const [field, value] of Object.entries(media)) {
				if (value === undefined || existing[field as keyof ExchangeMedia] !== undefined) continue;
				Object.assign(existing, { [field]: value });
			}
			return existing;
		}
		const created: ExchangeMedia = {
			...media,
			id: this.nextId(),
			kind: media.kind ?? mediaKindFromName(media.path ?? media.name) ?? "video",
		};
		this.items.set(key, created);
		return created;
	}

	list(): ExchangeMedia[] {
		return [...this.items.values()];
	}
}

/**
 * Collects clips onto tracks that may turn up in any order. Tracks are kept in
 * layer order, so a nested timeline's tracks can slot in between two others.
 */
export class TrackSet {
	private tracks = new Map<string, { order: number; track: ExchangeTrack }>();

	get({
		kind,
		order,
		name = "",
	}: {
		kind: ExchangeTrack["kind"];
		order: number;
		name?: string;
	}): ExchangeTrack {
		const key = `${kind}:${order}`;
		const existing = this.tracks.get(key);
		if (existing) return existing.track;
		const track = createTrack({ id: `track-${this.tracks.size + 1}`, kind, name });
		this.tracks.set(key, { order, track });
		return track;
	}

	list(): ExchangeTrack[] {
		const of = (kind: ExchangeTrack["kind"]) =>
			[...this.tracks.values()]
				.filter(({ track }) => track.kind === kind)
				.sort((a, b) => a.order - b.order)
				.map(({ track }) => track);
		return [...of("video"), ...of("audio")];
	}
}

/** Puts the visible part of a nested timeline onto the outer timeline's tracks. */
export function flattenNested({
	nested,
	into,
	order,
	start,
	duration,
	sourceStart,
	speed = 1,
	enabled = true,
	kinds = ["video", "audio"],
	audioOrder = order,
	nextId,
}: {
	nested: ExchangeTimeline;
	into: TrackSet;
	order: number;
	audioOrder?: number;
	start: number;
	duration: number;
	sourceStart: number;
	speed?: number;
	enabled?: boolean;
	kinds?: Array<ExchangeTrack["kind"]>;
	nextId: () => string;
}): void {
	const windowEnd = sourceStart + duration * speed;
	const counts = { video: 0, audio: 0 };
	for (const inner of nested.tracks) {
		const index = counts[inner.kind]++;
		if (!kinds.includes(inner.kind)) continue;
		const base = inner.kind === "video" ? order : audioOrder;
		const target = into.get({
			kind: inner.kind,
			order: base + index / 1000,
			name: inner.name,
		});
		const ids = new Map<string, string>();
		for (const clip of inner.clips) {
			const from = Math.max(clip.start, sourceStart);
			const to = Math.min(clipEnd(clip), windowEnd);
			if (to <= from) continue;
			const id = nextId();
			ids.set(clip.id, id);
			target.clips.push({
				...clip,
				id,
				linkId: undefined,
				start: Math.round(start + (from - sourceStart) / speed),
				duration: Math.round((to - from) / speed),
				sourceStart: Math.round(clip.sourceStart + (from - clip.start) * clip.speed),
				speed: clip.speed * speed,
				enabled: enabled && clip.enabled && inner.enabled,
				audio: clip.audio && { ...clip.audio, muted: clip.audio.muted || inner.muted },
			});
		}
		for (const transition of inner.transitions) {
			const fromId = transition.fromId && ids.get(transition.fromId);
			const toId = transition.toId && ids.get(transition.toId);
			if ((transition.fromId && !fromId) || (transition.toId && !toId)) continue;
			target.transitions.push({
				...transition,
				fromId,
				toId,
				inOffset: Math.round(transition.inOffset / speed),
				outOffset: Math.round(transition.outOffset / speed),
			});
		}
	}
}

export function reportNested(warnings: Warnings): void {
	warnings.count({
		key: "nested",
		describe: ({ count }) =>
			`${plural(count, "nested sequence")} ${wasWere(count)} unpacked onto the timeline.`,
	});
}

export function reportTooDeep(warnings: Warnings): void {
	warnings.count({
		key: "too-deep",
		describe: ({ count }) =>
			`${plural(count, "sequence")} nested inside other nested sequences ${wasWere(count)} left out.`,
	});
}

export function reportEffect({
	warnings,
	name,
}: {
	warnings: Warnings;
	name: string;
}): void {
	warnings.count({
		key: "effects",
		name,
		describe: ({ count, names }) =>
			`${plural(count, "effect")} ${wasWere(count)} left out because ${count === 1 ? "it only works" : "they only work"} in the other editor (${names}).`,
	});
}

export function reportGenerator({
	warnings,
	name,
}: {
	warnings: Warnings;
	name: string;
}): void {
	warnings.count({
		key: "generators",
		name,
		describe: ({ count, names }) =>
			`${plural(count, "generated clip")} (${names}) ${wasWere(count)} left out, leaving a gap of the same length.`,
	});
}

export function reportAnimation(warnings: Warnings): void {
	warnings.count({
		key: "animation",
		describe: ({ count }) =>
			`Animation on ${plural(count, "setting")} was left out; the starting value is used.`,
	});
}

export function reportRamp(warnings: Warnings): void {
	warnings.count({
		key: "ramps",
		describe: ({ count }) =>
			`${plural(count, "clip")} with changing speed now ${count === 1 ? "plays" : "play"} at ${count === 1 ? "its" : "their"} average speed.`,
	});
}

export function reportTransition({
	warnings,
	name,
}: {
	warnings: Warnings;
	name: string;
}): void {
	warnings.count({
		key: "transitions",
		name,
		describe: ({ count, names }) =>
			`${plural(count, "transition")} (${names}) became ${count === 1 ? "a cross dissolve" : "cross dissolves"}.`,
	});
}

export function reportAudioTransition(warnings: Warnings): void {
	warnings.count({
		key: "audio-transitions",
		describe: ({ count }) =>
			`${plural(count, "audio fade")} ${wasWere(count)} left out; the sound cuts instead.`,
	});
}
