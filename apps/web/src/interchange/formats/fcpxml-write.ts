// FCPXML 1.10 for Final Cut Pro and DaVinci Resolve. The bottom video track is
// the primary storyline; everything else hangs off it on numbered lanes.

import { fileStem, toFileUrl } from "../paths";
import { formatExact, formatRational, isDropFrameRate, ticksPerFrame, ticksToFrames } from "../time";
import { describeTransitionType } from "../transition-names";
import {
	clipEnd,
	hasTransform,
	timelineDuration,
	type ExchangeClip,
	type ExchangeMedia,
	type ExchangeRate,
	type ExchangeSize,
	type ExchangeTimeline,
	type ExchangeTrack,
	type ExchangeTransition,
} from "../types";
import { itemsWithGaps, mediaById } from "../normalize";
import { el, writeXml, type XmlElement } from "../xml";

/** Where Final Cut starts stills and titles, so both ends can be stretched. */
const STILL_START = 3600 * 120_000;
export const SILENCE_DB = -96;

const BASIC_TITLE =
	".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti";
const CROSS_DISSOLVE = "FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265";

/** A piece of the primary storyline that other clips can hang from. */
interface SpineItem {
	start: number;
	end: number;
	/** What the item's own clock reads at `start`. */
	local: number;
	attached: XmlElement[];
	markers: XmlElement[];
	build: (children: XmlElement[]) => XmlElement;
}

export function writeFcpxml({ timeline }: { timeline: ExchangeTimeline }): string {
	const { rate } = timeline;
	const size = timeline.size ?? { width: 1920, height: 1080 };
	const media = mediaById(timeline.media);
	const resources = new Resources({ rate, size, timeline });
	const onFrame = (ticks: number) => formatRational(ticksToFrames(ticks, rate), rate);
	let styleCount = 0;

	const place = ({
		clip,
		track,
		lane,
		offset,
		children = [],
	}: {
		clip: ExchangeClip;
		track: ExchangeTrack;
		lane?: number;
		offset: string;
		children?: XmlElement[];
	}): XmlElement => {
		const isSound = track.kind === "audio";
		const file = media.get(clip.mediaId ?? "");
		const enabled =
			clip.enabled && track.enabled && !(isSound && (track.muted || clip.audio?.muted));
		const common = {
			lane,
			offset,
			name: clip.name,
			start: formatExact(localStart(clip, file)),
			duration: onFrame(clip.duration),
			enabled: enabled ? undefined : 0,
		};
		const picture = isSound ? [] : pictureSettings({ clip, size });
		if (clip.title) {
			const { title } = clip;
			const id = `ts${++styleCount}`;
			return el(
				"title",
				{ ref: resources.effect("Basic Title", BASIC_TITLE), ...common },
				el("text", {}, el("text-style", { ref: id }, title.text)),
				el(
					"text-style-def",
					{ id },
					el("text-style", {
						font: title.fontFamily ?? "Helvetica",
						fontSize: round(title.fontSize ?? size.height / 15),
						fontColor: toFloats(title.color ?? "#ffffff"),
						bold: title.bold ? 1 : undefined,
						italic: title.italic ? 1 : undefined,
						alignment: title.align ?? "center",
					}),
				),
				...picture,
				...children,
			);
		}
		if (!file) return el("gap", { name: clip.name, offset, duration: common.duration }, ...children);
		if (file.kind === "image") {
			return el("video", { ref: resources.asset(file), ...common }, ...picture, ...children);
		}
		const silent = track.muted || clip.audio?.muted;
		const volume = isSound ? (clip.audio?.volumeDb ?? 0) : silent ? SILENCE_DB : (clip.audio?.volumeDb ?? 0);
		return el(
			"asset-clip",
			{
				ref: resources.asset(file),
				...common,
				srcEnable: isSound
					? file.kind === "video"
						? "audio"
						: undefined
					: clip.audio || !resources.hasSound(file)
						? undefined
						: "video",
				audioRole: clip.audio ? "dialogue" : undefined,
				tcFormat: "NDF",
			},
			(clip.speed !== 1 || clip.reversed) && speedMap({ clip, file }),
			...picture,
			clip.audio && volume !== 0 && el("adjust-volume", { amount: `${round(volume)}dB` }),
			...children,
		);
	};

	const transitionElement = ({
		transition,
		offset,
	}: {
		transition: ExchangeTransition;
		offset: string;
	}) => {
		const { name } = describeTransitionType(transition.type);
		return el(
			"transition",
			{ name, offset, duration: onFrame(transition.inOffset + transition.outOffset) },
			el("filter-video", {
				ref: resources.effect("Cross Dissolve", CROSS_DISSOLVE),
				name: "Cross Dissolve",
			}),
			el("filter-audio", {
				ref: resources.effect("Audio Crossfade", "FFAudioTransition"),
				name: "Audio Crossfade",
			}),
		);
	};

	/** A run of clips with the transitions around them, in document order. */
	const withTransitions = ({
		track,
		clips,
		toOffset,
		build,
	}: {
		track: ExchangeTrack;
		clips: Array<{ clip: ExchangeClip } | { gap: { start: number; duration: number } }>;
		toOffset: (ticks: number) => string;
		build: (item: { clip: ExchangeClip } | { gap: { start: number; duration: number } }) => XmlElement;
	}): XmlElement[] =>
		clips.flatMap((item) => {
			if ("gap" in item) return [build(item)];
			const { clip } = item;
			const arriving = track.transitions.find(({ toId }) => toId === clip.id);
			const leaving = track.transitions.find(({ fromId, toId }) => fromId === clip.id && !toId);
			return [
				...(arriving
					? [transitionElement({ transition: arriving, offset: toOffset(clip.start - arriving.inOffset) })]
					: []),
				build(item),
				...(leaving
					? [transitionElement({ transition: leaving, offset: toOffset(clipEnd(clip) - leaving.inOffset) })]
					: []),
			];
		});

	const [primary, ...overlays] = timeline.tracks.filter(({ kind }) => kind === "video");
	const sounds = timeline.tracks.filter(({ kind }) => kind === "audio");
	const total = timelineDuration(timeline);
	const spineOffset = (ticks: number) => onFrame(timeline.startTimecode + ticks);

	const spineItems = new Map<unknown, SpineItem>();
	const layout = itemsWithGaps(primary?.clips ?? []);
	const end = primary?.clips.at(-1) ? clipEnd(primary.clips[primary.clips.length - 1]) : 0;
	const lastNeeded = Math.max(
		0,
		...[...overlays, ...sounds].flatMap(({ clips }) => clips.map(({ start }) => start + 1)),
		...timeline.markers.map(({ time }) => time + 1),
	);
	if (lastNeeded > end || layout.length === 0) {
		const until = Math.max(total, end + Math.round(ticksPerFrame(rate)), framesUp(lastNeeded, rate));
		layout.push({ gap: { start: end, duration: until - end } });
	}
	for (const item of layout) {
		const isGap = "gap" in item;
		const span = isGap ? item.gap : item.clip;
		spineItems.set(isGap ? item.gap : item.clip, {
			start: span.start,
			end: clipEnd(span),
			local: isGap ? 0 : localStart(item.clip, media.get(item.clip.mediaId ?? "")),
			attached: [],
			markers: [],
			build: (children) =>
				isGap
					? el(
							"gap",
							{ name: "Gap", offset: spineOffset(span.start), duration: onFrame(span.duration) },
							...children,
						)
					: place({
							clip: item.clip,
							track: primary,
							offset: spineOffset(span.start),
							children,
						}),
		});
	}
	const anchors = [...spineItems.values()];
	const anchorAt = (time: number) =>
		anchors.find((item) => time >= item.start && time < item.end) ?? anchors[anchors.length - 1];

	const connect = (track: ExchangeTrack, lane: number) => {
		for (const run of joinedRuns(track)) {
			const { start } = run[0];
			const anchor = anchorAt(start);
			const offset = formatExact(anchor.local + start - anchor.start);
			const hasTransition = track.transitions.some(({ fromId, toId }) =>
				run.some(({ id }) => id === fromId || id === toId),
			);
			anchor.attached.push(
				hasTransition
					? el(
							"spine",
							{ lane, offset },
							...withTransitions({
								track,
								clips: run.map((clip) => ({ clip })),
								toOffset: (ticks) => onFrame(ticks - start),
								build: (item) =>
									"clip" in item
										? place({ clip: item.clip, track, offset: onFrame(item.clip.start - start) })
										: el("gap", { duration: onFrame(item.gap.duration) }),
							}),
						)
					: place({ clip: run[0], track, lane, offset }),
			);
		}
	};
	for (const [index, track] of overlays.entries()) connect(track, index + 1);
	for (const [index, track] of sounds.entries()) connect(track, -(index + 1));

	for (const marker of timeline.markers) {
		const anchor = anchorAt(marker.time);
		anchor.markers.push(
			el("marker", {
				start: formatExact(anchor.local + marker.time - anchor.start),
				duration: onFrame(Math.max(marker.duration, ticksPerFrame(rate))),
				value: marker.name || "Marker",
				note: marker.note,
			}),
		);
	}

	const spine = el(
		"spine",
		{},
		...(primary
			? withTransitions({
					track: primary,
					clips: layout,
					toOffset: spineOffset,
					build: (item) => buildSpineItem(spineItems.get("gap" in item ? item.gap : item.clip)),
				})
			: anchors.map(buildSpineItem)),
	);
	const sequence = el(
		"sequence",
		{
			format: resources.sequenceFormat,
			duration: onFrame(Math.max(total, anchors[anchors.length - 1].end)),
			tcStart: onFrame(timeline.startTimecode),
			tcFormat: timeline.dropFrame && isDropFrameRate(rate) ? "DF" : "NDF",
			audioLayout: "stereo",
			audioRate: "48k",
		},
		spine,
	);
	return writeXml({
		doctype: "fcpxml",
		root: el(
			"fcpxml",
			{ version: "1.10" },
			el("resources", {}, ...resources.elements()),
			el(
				"library",
				{},
				el("event", { name: timeline.name }, el("project", { name: timeline.name }, sequence)),
			),
		),
	});
}

function buildSpineItem(item: SpineItem | undefined): XmlElement {
	if (!item) throw new Error("A storyline item went missing");
	return item.build([...item.attached, ...item.markers]);
}

const framesUp = (ticks: number, rate: ExchangeRate) => {
	const frame = ticksPerFrame(rate);
	return Math.round(Math.ceil(ticks / frame) * frame);
};

const round = (value: number) => Number(value.toFixed(4));

const toFloats = (colour: string) =>
	[1, 3, 5]
		.map((at) => round((Number.parseInt(colour.slice(at, at + 2), 16) || 0) / 255))
		.concat(1)
		.join(" ");

/** The clip's own clock at its first frame. A retimed clip's clock is retimed. */
function localStart(clip: ExchangeClip, file: ExchangeMedia | undefined): number {
	if (!file || file.kind === "image" || clip.title) return STILL_START;
	const base = file.timecodeStart ?? 0;
	if (!clip.reversed) return base + Math.round(clip.sourceStart / clip.speed);
	const length = file.duration ?? clip.sourceStart + clip.duration * clip.speed;
	return base + Math.round((length - clip.sourceStart) / clip.speed - clip.duration);
}

function speedMap({ clip, file }: { clip: ExchangeClip; file: ExchangeMedia }): XmlElement {
	const base = file.timecodeStart ?? 0;
	const length = file.duration ?? Math.round(clip.sourceStart + clip.duration * clip.speed);
	const points = [
		{ time: base, value: clip.reversed ? base + length : base },
		{
			time: base + Math.round(length / clip.speed),
			value: clip.reversed ? base : base + length,
		},
	];
	return el(
		"timeMap",
		{},
		...points.map(({ time, value }) =>
			el("timept", { time: formatExact(time), value: formatExact(value), interp: "linear" }),
		),
	);
}

/** Final Cut measures position in percent of the frame's height, y upwards. */
function pictureSettings({
	clip,
	size,
}: {
	clip: ExchangeClip;
	size: ExchangeSize;
}): XmlElement[] {
	const { x, y, scaleX, scaleY, rotation } = clip.transform;
	return [
		...(hasTransform(clip.transform)
			? [
					el("adjust-transform", {
						position: `${round((x / size.height) * 100)} ${round((-y / size.height) * 100)}`,
						scale: `${round(scaleX)} ${round(scaleY)}`,
						rotation: rotation ? round(-rotation) : undefined,
					}),
				]
			: []),
		...(clip.opacity !== 1 ? [el("adjust-blend", { amount: round(clip.opacity) })] : []),
	];
}

/** Clips that meet in a transition have to travel together. */
function joinedRuns(track: ExchangeTrack): ExchangeClip[][] {
	const joined = new Set(
		track.transitions.filter(({ fromId, toId }) => fromId && toId).map(({ toId }) => toId),
	);
	const runs: ExchangeClip[][] = [];
	for (const clip of track.clips) {
		if (joined.has(clip.id) && runs.length > 0) runs[runs.length - 1].push(clip);
		else runs.push([clip]);
	}
	return runs;
}

class Resources {
	readonly sequenceFormat = "r1";
	private items: XmlElement[] = [];
	private ids = new Map<string, string>();
	private rate: ExchangeRate;
	private size: ExchangeSize;
	private audible: Set<string>;

	constructor({
		rate,
		size,
		timeline,
	}: {
		rate: ExchangeRate;
		size: ExchangeSize;
		timeline: ExchangeTimeline;
	}) {
		this.rate = rate;
		this.size = size;
		this.audible = new Set(
			timeline.tracks.flatMap(({ clips }) =>
				clips.flatMap(({ audio, mediaId }) => (audio && mediaId ? [mediaId] : [])),
			),
		);
		this.format({ rate, size });
	}

	elements = () => this.items;

	hasSound = (file: ExchangeMedia) =>
		file.kind !== "image" && (this.audible.has(file.id) || (file.audioChannels ?? 0) > 0);

	private once(key: string, build: (id: string) => XmlElement): string {
		const existing = this.ids.get(key);
		if (existing) return existing;
		const id = `r${this.ids.size + 1}`;
		this.ids.set(key, id);
		this.items.push(build(id));
		return id;
	}

	private format({ rate, size }: { rate?: ExchangeRate; size: ExchangeSize }): string {
		const frame = rate ? formatRational(1, rate) : undefined;
		return this.once(`format:${frame}:${size.width}x${size.height}`, (id) =>
			el("format", {
				id,
				name: rate ? undefined : "FFVideoFormatRateUndefined",
				frameDuration: frame,
				width: size.width,
				height: size.height,
				colorSpace: "1-1-1 (Rec. 709)",
			}),
		);
	}

	effect(name: string, uid: string): string {
		return this.once(`effect:${uid}`, (id) => el("effect", { id, name, uid }));
	}

	asset(file: ExchangeMedia): string {
		const isStill = file.kind === "image";
		const format =
			file.kind === "audio"
				? undefined
				: this.format({
						rate: isStill ? undefined : (file.rate ?? this.rate),
						size: file.size ?? this.size,
					});
		const hasSound = this.hasSound(file);
		return this.once(`asset:${file.id}`, (id) =>
			el(
				"asset",
				{
					id,
					name: fileStem(file.name),
					start: formatExact(file.timecodeStart ?? 0),
					duration: isStill ? "0s" : file.duration === undefined ? undefined : formatExact(file.duration),
					hasVideo: file.kind === "audio" ? undefined : 1,
					format,
					hasAudio: hasSound ? 1 : undefined,
					audioSources: hasSound ? 1 : undefined,
					audioChannels: hasSound ? (file.audioChannels ?? 2) : undefined,
					audioRate: hasSound ? (file.sampleRate ?? 48_000) : undefined,
				},
				el("media-rep", { kind: "original-media", src: toFileUrl(file.path ?? file.name) }),
			),
		);
	}
}
