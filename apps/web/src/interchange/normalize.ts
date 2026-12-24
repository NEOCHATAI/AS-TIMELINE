// Shapes a timeline so converters can stay simple: whole frames, transitions
// placed the way a format wants them, and sound as separate clips or not.

import { framesToTicks, ticksPerFrame, ticksToFrames } from "./time";
import {
	clipEnd,
	createTrack,
	TICKS_PER_SECOND,
	type ExchangeClip,
	type ExchangeMedia,
	type ExchangeTimeline,
	type ExchangeTrack,
	type ExchangeTransition,
} from "./types";
import { plural, wasWere, type Warnings } from "./warnings";

export const sortClips = (clips: ExchangeClip[]) =>
	clips.toSorted((a, b) => a.start - b.start);

export const mediaById = (media: ExchangeMedia[]) =>
	new Map(media.map((item) => [item.id, item]));

export interface Gap {
	start: number;
	duration: number;
}

/** A track's clips and the spaces between them, in order. */
export function itemsWithGaps(
	clips: ExchangeClip[],
): Array<{ clip: ExchangeClip } | { gap: Gap }> {
	const items: Array<{ clip: ExchangeClip } | { gap: Gap }> = [];
	let position = 0;
	for (const clip of clips) {
		if (clip.start > position) {
			items.push({ gap: { start: position, duration: clip.start - position } });
		}
		items.push({ clip });
		position = clipEnd(clip);
	}
	return items;
}

const mapTracks = (
	timeline: ExchangeTimeline,
	change: (track: ExchangeTrack) => ExchangeTrack,
): ExchangeTimeline => ({ ...timeline, tracks: timeline.tracks.map(change) });

/** Moves every edge to the nearest frame. Clips shorter than one are dropped. */
export function snapToFrames({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings?: Warnings;
}): ExchangeTimeline {
	const { rate } = timeline;
	const snap = (ticks: number) => framesToTicks(ticksToFrames(ticks, rate), rate);
	return {
		...mapTracks(timeline, (track) => {
			const clips = track.clips
				.map((clip) => {
					const start = snap(clip.start);
					return { ...clip, start, duration: snap(clipEnd(clip)) - start };
				})
				.filter((clip) => {
					if (clip.duration > 0) return true;
					warnings?.count({
						key: "short",
						describe: ({ count }) =>
							`${plural(count, "clip")} shorter than one frame ${wasWere(count)} left out.`,
					});
					return false;
				});
			const kept = new Set(clips.map((clip) => clip.id));
			return {
				...track,
				clips,
				transitions: track.transitions
					.map((transition) => ({
						...transition,
						fromId: keep(transition.fromId, kept),
						toId: keep(transition.toId, kept),
						inOffset: snap(transition.inOffset),
						outOffset: snap(transition.outOffset),
					}))
					.filter(
						({ fromId, toId, inOffset, outOffset }) =>
							(fromId || toId) && inOffset + outOffset > 0,
					),
			};
		}),
		markers: timeline.markers.map((marker) => ({
			...marker,
			time: snap(marker.time),
			duration: snap(marker.duration),
		})),
	};
}

const keep = (id: string | undefined, kept: Set<string>) =>
	id !== undefined && kept.has(id) ? id : undefined;

/** Unused source before and after what a clip shows, in timeline time. */
export function clipHandles(
	clip: ExchangeClip,
	media: ExchangeMedia | undefined,
): { head: number; tail: number } {
	if (!media || media.kind === "image" || clip.title) {
		return { head: Number.POSITIVE_INFINITY, tail: Number.POSITIVE_INFINITY };
	}
	const head = Math.max(0, clip.sourceStart / clip.speed);
	const tail =
		media.duration === undefined
			? Number.POSITIVE_INFINITY
			: Math.max(
					0,
					(media.duration - clip.sourceStart) / clip.speed - clip.duration,
				);
	return { head, tail };
}

/** Moves the end of `from` and the start of `to` to a new cut point. */
function moveCut({
	from,
	to,
	by,
}: {
	from?: ExchangeClip;
	to?: ExchangeClip;
	by: number;
}): void {
	if (from) from.duration += by;
	if (to) {
		to.start += by;
		to.duration -= by;
		to.sourceStart = Math.max(0, to.sourceStart + by * to.speed);
	}
}

function withEditableClips(
	track: ExchangeTrack,
	edit: (
		transition: ExchangeTransition,
		clips: { from?: ExchangeClip; to?: ExchangeClip },
		track: ExchangeTrack,
	) => ExchangeTransition | null,
): ExchangeTrack {
	if (track.transitions.length === 0) return track;
	const clips = track.clips.map((clip) => ({ ...clip }));
	const byId = new Map(clips.map((clip) => [clip.id, clip]));
	const next = { ...track, clips };
	const transitions = track.transitions
		.map((transition) =>
			edit(
				transition,
				{
					from: transition.fromId ? byId.get(transition.fromId) : undefined,
					to: transition.toId ? byId.get(transition.toId) : undefined,
				},
				next,
			),
		)
		.filter((transition) => transition !== null);
	return { ...next, transitions };
}

/**
 * The app starts a transition at the cut, with the old clip playing on
 * underneath. This moves cuts so every transition in the timeline is like that,
 * without changing what is on screen.
 */
export function startTransitionsAtCuts(timeline: ExchangeTimeline): ExchangeTimeline {
	const media = mediaById(timeline.media);
	return mapTracks(timeline, (track) =>
		withEditableClips(track, (transition, { from, to }) => {
			const total = transition.inOffset + transition.outOffset;
			if (to) {
				const { head } = clipHandles(to, to.mediaId ? media.get(to.mediaId) : undefined);
				const by = Math.min(
					transition.inOffset,
					Math.floor(head),
					from ? from.duration - 1 : to.start,
				);
				moveCut({ from, to, by: -Math.max(0, by) });
				return { ...transition, inOffset: 0, outOffset: total - (transition.inOffset - Math.max(0, by)) };
			}
			if (from) {
				moveCut({ from, by: transition.outOffset });
				return { ...transition, inOffset: total, outOffset: 0 };
			}
			return null;
		}),
	);
}

/**
 * Most editors centre a transition on its cut. Moves cuts to the middle of
 * their transitions, again without changing the picture. On `fadesOnTrack`
 * that includes clips that fade to or from empty space.
 */
export function centreTransitionsOnCuts({
	timeline,
	fadesOnTrack,
}: {
	timeline: ExchangeTimeline;
	fadesOnTrack?: string;
}): ExchangeTimeline {
	const { rate } = timeline;
	const half = (ticks: number) =>
		framesToTicks(Math.floor(ticksToFrames(ticks, rate) / 2), rate);
	return mapTracks(timeline, (track) =>
		withEditableClips(track, (transition, { from, to }, { id, clips }) => {
			const total = transition.inOffset + transition.outOffset;
			const before = half(total);
			if (from && to) {
				moveCut({ from, to, by: before - transition.inOffset });
				return { ...transition, inOffset: before, outOffset: total - before };
			}
			if (id !== fadesOnTrack) return transition;
			if (to && gapBefore(clips, to) > 0) {
				moveCut({ to, by: before - transition.inOffset });
				return { ...transition, inOffset: before, outOffset: total - before };
			}
			if (from && gapAfter(clips, from) > 0) {
				moveCut({ from, by: before - transition.inOffset });
				return { ...transition, inOffset: before, outOffset: total - before };
			}
			return transition;
		}),
	);
}

function gapBefore(clips: ExchangeClip[], clip: ExchangeClip): number {
	const index = clips.indexOf(clip);
	return clip.start - (index > 0 ? clipEnd(clips[index - 1]) : 0);
}

function gapAfter(clips: ExchangeClip[], clip: ExchangeClip): number {
	const next = clips[clips.indexOf(clip) + 1];
	return next ? next.start - clipEnd(clip) : 0;
}

/**
 * Other editors need real footage under both sides of a transition. Where the
 * old clip has none left, the transition slides earlier into the new clip's
 * unused start, and is shortened by whatever is still missing.
 */
export function fitTransitionsToFootage({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): ExchangeTimeline {
	const media = mediaById(timeline.media);
	const frame = ticksPerFrame(timeline.rate);
	const wholeFrames = (ticks: number) =>
		ticks === Number.POSITIVE_INFINITY
			? ticks
			: framesToTicks(Math.floor(ticks / frame + 1e-6), timeline.rate);
	return mapTracks(timeline, (track) =>
		withEditableClips(track, (transition, { from, to }) => {
			if (!from || !to) return transition;
			const { inOffset, outOffset } = transition;
			const tail = wholeFrames(clipHandles(from, media.get(from.mediaId ?? "")).tail);
			const head = wholeFrames(clipHandles(to, media.get(to.mediaId ?? "")).head);
			if (tail >= outOffset && head >= inOffset) return transition;
			const before = Math.min(inOffset, head);
			const after = Math.min(outOffset, tail);
			const earlier = Math.max(
				0,
				Math.min(outOffset - after, head - before, from.duration - frame - before),
			);
			const length = Math.round(before + after + earlier);
			if (length < frame) {
				warnings.count({
					key: "no-footage",
					describe: ({ count }) =>
						`${plural(count, "transition")} ${wasWere(count)} left out: the clips have no spare frames under ${count === 1 ? "it" : "them"}, which other editors need. Trim the clips a little to keep ${count === 1 ? "it" : "them"}.`,
				});
				return null;
			}
			if (length < inOffset + outOffset - 1) {
				warnings.count({
					key: "short-footage",
					describe: ({ count }) =>
						`${plural(count, "transition")} ${wasWere(count)} shortened to fit the spare frames in the clips.`,
				});
			}
			moveCut({ from, to, by: -Math.round(earlier) });
			return { ...transition, inOffset: Math.round(before), outOffset: Math.round(after + earlier) };
		}),
	);
}

/** Gives the sound inside video clips its own linked clips on audio tracks. */
export function splitOffSound(timeline: ExchangeTimeline): ExchangeTimeline {
	const video: ExchangeTrack[] = [];
	const sound: ExchangeTrack[] = [];
	for (const track of timeline.tracks) {
		if (track.kind !== "video") continue;
		const linked: ExchangeClip[] = [];
		const clips = track.clips.map((clip) => {
			if (!clip.audio) return clip;
			const linkId = clip.linkId ?? clip.id;
			linked.push({ ...clip, id: `${clip.id}-audio`, linkId });
			return { ...clip, linkId, audio: null };
		});
		video.push({ ...track, clips });
		if (linked.length > 0) {
			sound.push(
				createTrack({
					id: `${track.id}-audio`,
					kind: "audio",
					name: track.name,
					muted: track.muted,
					clips: linked,
				}),
			);
		}
	}
	const audio = timeline.tracks.filter((track) => track.kind === "audio");
	return { ...timeline, tracks: [...video, ...sound, ...audio] };
}

/** The reverse: sound that exactly follows its picture goes back inside it. */
export function rejoinSound(timeline: ExchangeTimeline): ExchangeTimeline {
	const tolerance = ticksPerFrame(timeline.rate) * 1.01;
	const near = (a: number, b: number) => Math.abs(a - b) <= tolerance;
	const joined = new Set<string>();

	const audioTracks = timeline.tracks.filter((track) => track.kind === "audio");
	const waiting = new Map<string, Array<{ clip: ExchangeClip; track: ExchangeTrack }>>();
	for (const track of audioTracks) {
		for (const clip of track.clips) {
			if (!clip.mediaId) continue;
			const list = waiting.get(clip.mediaId) ?? [];
			list.push({ clip, track });
			waiting.set(clip.mediaId, list);
		}
	}

	const tracks = timeline.tracks.map((track) => {
		if (track.kind !== "video") return track;
		const partners = new Map<ExchangeClip, { clip: ExchangeClip; track: ExchangeTrack }>();
		for (const clip of track.clips) {
			if (clip.audio || !clip.mediaId) continue;
			const partner = waiting.get(clip.mediaId)?.find(
				({ clip: sound }) =>
					!joined.has(sound.id) &&
					near(sound.start, clip.start) &&
					near(clipEnd(sound), clipEnd(clip)) &&
					Math.abs(sound.speed - clip.speed) < 0.01 &&
					near(sound.sourceStart / sound.speed, clip.sourceStart / clip.speed),
			);
			if (!partner) continue;
			joined.add(partner.clip.id);
			partners.set(clip, partner);
		}
		const muted =
			partners.size > 0 && [...partners.values()].every((partner) => partner.track.muted);
		return {
			...track,
			muted: track.muted || muted,
			clips: track.clips.map((clip) => {
				const partner = partners.get(clip);
				if (!partner) return clip;
				return {
					...clip,
					audio: {
						volumeDb: partner.clip.audio?.volumeDb ?? 0,
						// A switched-off clip's sound is switched off with it.
						muted:
							clip.enabled &&
							((partner.clip.audio?.muted ?? false) || (partner.track.muted && !muted)),
					},
				};
			}),
		};
	});
	return {
		...timeline,
		tracks: tracks
			.map((track) =>
				track.kind === "audio"
					? { ...track, clips: track.clips.filter((clip) => !joined.has(clip.id)) }
					: track,
			)
			.filter((track) => track.kind === "video" || track.clips.length > 0),
	};
}

/** Splits overlapping clips into as few non-overlapping rows as needed. */
export function layerClips(clips: ExchangeClip[]): ExchangeClip[][] {
	const rows: ExchangeClip[][] = [];
	for (const clip of sortClips(clips)) {
		const row = rows.find((candidate) => clipEnd(candidate[candidate.length - 1]) <= clip.start);
		if (row) row.push(clip);
		else rows.push([clip]);
	}
	return rows;
}

const LONGEST_TIMELINE = TICKS_PER_SECOND * 3600 * 100;

const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

/** Damaged files can say anything: keeps only clips the app could really play. */
function repairClip(clip: ExchangeClip): ExchangeClip | null {
	const { transform } = clip;
	const early = Math.max(0, -clip.start);
	const start = Math.max(0, clip.start);
	const duration = clip.duration - early;
	if (!(duration > 0) || !(start + duration <= LONGEST_TIMELINE)) return null;
	const speed = clip.speed > 0 && Number.isFinite(clip.speed) ? clip.speed : 1;
	const sourceStart = Math.max(0, finite(clip.sourceStart, 0) + early * speed);
	return {
		...clip,
		start: Math.round(start),
		duration: Math.max(1, Math.round(duration)),
		speed,
		sourceStart: Math.round(Math.min(sourceStart, LONGEST_TIMELINE)),
		opacity: Math.min(1, Math.max(0, finite(clip.opacity, 1))),
		transform: {
			x: finite(transform.x, 0),
			y: finite(transform.y, 0),
			scaleX: finite(transform.scaleX, 1),
			scaleY: finite(transform.scaleY, 1),
			rotation: finite(transform.rotation, 0) % 360,
		},
	};
}

/** Cleans up what a reader produced, whatever the format. */
export function tidyImported({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): ExchangeTimeline {
	const sorted = mapTracks(timeline, (track) => {
		const clips = track.clips.map(repairClip).filter((clip) => clip !== null);
		for (let lost = track.clips.length - clips.length; lost > 0; lost--) {
			warnings.count({
				key: "impossible",
				describe: ({ count }) =>
					`${plural(count, "clip")} ${wasWere(count)} left out because the file gives ${count === 1 ? "it" : "them"} no usable length.`,
			});
		}
		const kept = new Set(clips.map(({ id }) => id));
		return {
			...track,
			clips: sortClips(clips),
			transitions: track.transitions
				.map((transition) => ({
					...transition,
					fromId: keep(transition.fromId, kept),
					toId: keep(transition.toId, kept),
					inOffset: Math.max(0, finite(transition.inOffset, 0)),
					outOffset: Math.max(0, finite(transition.outOffset, 0)),
				}))
				.filter(
					({ fromId, toId, inOffset, outOffset }) =>
						(fromId || toId) && inOffset + outOffset > 0 && inOffset + outOffset < LONGEST_TIMELINE,
				),
		};
	});
	const joined = rejoinSound(startTransitionsAtCuts(sorted));
	const used = new Set(joined.tracks.flatMap((track) => track.clips.map((clip) => clip.mediaId)));
	return {
		...joined,
		tracks: joined.tracks
			.map((track) => ({ ...track, clips: track.clips.filter((clip) => clip.duration > 0) }))
			.filter((track) => track.clips.length > 0),
		media: joined.media.filter((item) => used.has(item.id)),
		markers: joined.markers
			.filter(({ time }) => time >= 0 && time <= LONGEST_TIMELINE)
			.toSorted((a, b) => a.time - b.time),
	};
}
