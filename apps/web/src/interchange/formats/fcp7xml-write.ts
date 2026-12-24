// Final Cut Pro 7 XML ("xmeml" version 5): the format Premiere Pro and DaVinci
// Resolve both import. Element order and units follow what Premiere writes:
//  - a sped-up clip counts in/out in its own sped-up frames;
//  - Scale is a percentage of the file's real pixels, not of the frame;
//  - Center is a fraction of the file's own width and height.

import { mediaById } from "../normalize";
import { toFcp7Url } from "../paths";
import {
	formatTimecode,
	isDropFrameRate,
	isNtsc,
	ticksToFrames,
	timebaseOf,
} from "../time";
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
import type { Warnings } from "../warnings";
import { plural, wasWere } from "../warnings";
import { el, writeXml, type XmlContent, type XmlElement } from "../xml";
import { dbToGain } from "./shared";

/** Premiere counts 254,016,000,000 ticks a second; ours divide that exactly. */
const PREMIERE_TICKS = BigInt(2_116_800);
const premiereTicks = (ticks: number) => String(BigInt(Math.round(ticks)) * PREMIERE_TICKS);

const bool = (value: boolean) => (value ? "TRUE" : "FALSE");

const rateElement = (rate: ExchangeRate) =>
	el(
		"rate",
		{},
		el("timebase", {}, timebaseOf(rate)),
		el("ntsc", {}, bool(isNtsc(rate))),
	);

export const fitScale = ({
	media,
	frame,
}: {
	media: ExchangeSize | undefined;
	frame: ExchangeSize | undefined;
}) =>
	media && frame && media.width > 0 && media.height > 0
		? Math.min(frame.width / media.width, frame.height / media.height)
		: 1;

/** Final Cut 7 has no name for fast exact values, so keep a sane precision. */
const decimal = (value: number) => Number(value.toFixed(6));

interface TrackItem {
	id: string;
	clip?: ExchangeClip;
	transition?: ExchangeTransition;
}

interface TrackLayout {
	track: ExchangeTrack;
	items: TrackItem[];
	/** Which channel of the file an audio track plays; stereo needs two tracks. */
	channel?: number;
	channels?: number;
}

interface LinkMember {
	id: string;
	mediatype: "video" | "audio";
	trackindex: number;
	clipindex: number;
}

export function writeFcp7Xml({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): string {
	const { rate } = timeline;
	const media = mediaById(timeline.media);
	const frames = (ticks: number) => ticksToFrames(ticks, rate);
	const layouts = layOutTracks({ timeline, media });
	const links = collectLinks(layouts);
	const writtenFiles = new Set<string>();
	const size = timeline.size ?? { width: 1920, height: 1080 };

	const fileElement = (file: ExchangeMedia): XmlElement => {
		const id = `file-${file.id}`;
		if (writtenFiles.has(id)) return el("file", { id });
		writtenFiles.add(id);
		const own = file.rate ?? rate;
		const start = ticksToFrames(file.timecodeStart ?? 0, own);
		const isStill = file.kind === "image";
		return el(
			"file",
			{ id },
			el("name", {}, file.name),
			el("pathurl", {}, toFcp7Url(file.path ?? file.name)),
			rateElement(own),
			!isStill &&
				file.duration !== undefined &&
				el("duration", {}, ticksToFrames(file.duration, own)),
			el(
				"timecode",
				{},
				rateElement(own),
				el("string", {}, formatTimecode({ frames: start, rate: own })),
				el("frame", {}, start),
				el("displayformat", {}, "NDF"),
				file.reel && el("reel", {}, el("name", {}, file.reel)),
			),
			el(
				"media",
				{},
				file.kind !== "audio" &&
					el(
						"video",
						{},
						el(
							"samplecharacteristics",
							{},
							rateElement(own),
							el("width", {}, file.size?.width ?? size.width),
							el("height", {}, file.size?.height ?? size.height),
							el("anamorphic", {}, "FALSE"),
							el("pixelaspectratio", {}, "square"),
							el("fielddominance", {}, "none"),
						),
					),
				(file.audioChannels ?? 0) > 0 &&
					el(
						"audio",
						{},
						el(
							"samplecharacteristics",
							{},
							el("depth", {}, 16),
							el("samplerate", {}, file.sampleRate ?? 48_000),
						),
						el("channelcount", {}, file.audioChannels),
					),
			),
		);
	};

	const linkElements = (clip: ExchangeClip): XmlElement[] => {
		const members = clip.linkId ? (links.get(clip.linkId) ?? []) : [];
		if (members.length < 2) return [];
		return members.map((member) =>
			el(
				"link",
				{},
				el("linkclipref", {}, member.id),
				el("mediatype", {}, member.mediatype),
				el("trackindex", {}, member.trackindex),
				el("clipindex", {}, member.clipindex),
				member.mediatype === "audio" && el("groupindex", {}, 1),
			),
		);
	};

	/** -1 marks an edge that lies under a transition. */
	const edges = (clip: ExchangeClip, track: ExchangeTrack) => {
		const arriving = track.transitions.find((item) => item.toId === clip.id);
		const leaving = track.transitions.find((item) => item.fromId === clip.id);
		const start = frames(clip.start - (arriving?.inOffset ?? 0));
		const end = frames(clipEnd(clip) + (leaving?.outOffset ?? 0));
		return {
			start,
			end,
			shownStart: arriving ? -1 : start,
			shownEnd: leaving ? -1 : end,
			sourceStart: Math.max(0, clip.sourceStart - (arriving?.inOffset ?? 0) * clip.speed),
		};
	};

	const clipItem = (item: TrackItem, layout: TrackLayout): XmlElement | null => {
		const { clip } = item;
		const { track, channel, channels } = layout;
		if (!clip) return null;
		const { start, end, shownStart, shownEnd, sourceStart } = edges(clip, track);
		const length = end - start;
		if (clip.title) {
			return titleItem({ clip, id: item.id, rate, size, length, shownStart, shownEnd });
		}
		const file = media.get(clip.mediaId ?? "");
		if (!file) return null;

		const retimed = clip.speed !== 1 || Boolean(clip.reversed);
		const perFrame = 1 / clip.speed;
		const consumed = length * clip.speed;
		const total =
			file.duration === undefined || file.kind === "image"
				? undefined
				: frames(file.duration);
		const from = clip.reversed && total !== undefined
			? Math.max(0, total - frames(sourceStart) - consumed)
			: frames(sourceStart);
		const inPoint = Math.round(from * perFrame);
		const outPoint = inPoint + length;
		const duration = Math.max(outPoint, Math.floor((total ?? outPoint) * (total === undefined ? 1 : perFrame)));
		const isAudio = track.kind === "audio";

		return el(
			"clipitem",
			{
				id: item.id,
				...(isAudio ? { premiereChannelType: channels === 1 ? "mono" : "stereo" } : {}),
			},
			el("masterclipid", {}, `masterclip-${file.id}`),
			el("name", {}, clip.name || file.name),
			el("enabled", {}, bool(clip.enabled && !(isAudio && clip.audio?.muted))),
			el("duration", {}, duration),
			rateElement(rate),
			el("start", {}, shownStart),
			el("end", {}, shownEnd),
			el("in", {}, inPoint),
			el("out", {}, outPoint),
			el("pproTicksIn", {}, premiereTicks(sourceStart)),
			el("pproTicksOut", {}, premiereTicks(sourceStart + (clipEnd(clip) - clip.start) * clip.speed)),
			!isAudio && el("alphatype", {}, "none"),
			!isAudio && el("pixelaspectratio", {}, "square"),
			!isAudio && el("anamorphic", {}, "FALSE"),
			fileElement(file),
			isAudio &&
				el(
					"sourcetrack",
					{},
					el("mediatype", {}, "audio"),
					el("trackindex", {}, channel ?? 1),
				),
			...(isAudio ? [] : pictureFilters({ clip, file, frame: size, warnings })),
			retimed &&
				timeRemapFilter({
					clip,
					inPoint,
					outPoint,
					duration,
					mediatype: isAudio ? "audio" : "video",
				}),
			isAudio && clip.audio && clip.audio.volumeDb !== 0 && levelFilter(clip.audio.volumeDb),
			...linkElements(clip),
		);
	};

	const transitionItem = ({ transition, track }: { transition: ExchangeTransition; track: ExchangeTrack }) => {
		const clip = track.clips.find(({ id }) => id === (transition.toId ?? transition.fromId));
		if (!clip) return null;
		const cut = transition.toId ? clip.start : clipEnd(clip);
		const start = frames(cut - transition.inOffset);
		const end = frames(cut + transition.outOffset);
		const { name, type, wipe } = describeTransitionType(transition.type);
		const isDip = type === "dip-black" || type === "dip-white";
		const effectId = isDip ? "Dip to Color Dissolve" : wipe ? "Edge Wipe" : "Cross Dissolve";
		return el(
			"transitionitem",
			{},
			el("start", {}, start),
			el("end", {}, end),
			el(
				"alignment",
				{},
				!transition.fromId ? "start-black" : !transition.toId ? "end-black" : "center",
			),
			el("cutPointTicks", {}, premiereTicks(transition.inOffset)),
			rateElement(rate),
			el(
				"effect",
				{},
				el("name", {}, name),
				el("effectid", {}, effectId),
				el("effectcategory", {}, wipe ? "Wipe" : "Dissolve"),
				el("effecttype", {}, "transition"),
				el("mediatype", {}, "video"),
				el("wipecode", {}, wipe ?? 0),
				el("wipeaccuracy", {}, 100),
				el("startratio", {}, 0),
				el("endratio", {}, 1),
				el("reverse", {}, bool(type === "wipe-right" || type === "wipe-down")),
			),
		);
	};

	const trackElement = (layout: TrackLayout) => {
		const { track, items, channel, channels } = layout;
		const isAudio = track.kind === "audio";
		return el(
			"track",
			isAudio
				? {
						currentExplodedTrackIndex: (channel ?? 1) - 1,
						totalExplodedTrackCount: channels ?? 1,
						premiereTrackType: channels === 1 ? "Mono" : "Stereo",
					}
				: {},
			...items.map((item) =>
				item.transition
					? transitionItem({ transition: item.transition, track })
					: clipItem(item, layout),
			),
			el("enabled", {}, bool(track.enabled && !(isAudio && track.muted))),
			el("locked", {}, "FALSE"),
		);
	};

	const total = frames(timelineDuration(timeline));
	const startFrame = frames(timeline.startTimecode);
	const dropFrame = timeline.dropFrame && isDropFrameRate(rate);
	const sequence = el(
		"sequence",
		{ id: "sequence-1" },
		el("duration", {}, total),
		rateElement(rate),
		el("name", {}, timeline.name),
		el(
			"media",
			{},
			el(
				"video",
				{},
				el(
					"format",
					{},
					el(
						"samplecharacteristics",
						{},
						rateElement(rate),
						el("width", {}, size.width),
						el("height", {}, size.height),
						el("anamorphic", {}, "FALSE"),
						el("pixelaspectratio", {}, "square"),
						el("fielddominance", {}, "none"),
						el("colordepth", {}, 24),
					),
				),
				...(layouts.some(({ track }) => track.kind === "video")
					? layouts.filter(({ track }) => track.kind === "video").map(trackElement)
					: [el("track")]),
			),
			el(
				"audio",
				{},
				el("numOutputChannels", {}, 2),
				el(
					"format",
					{},
					el(
						"samplecharacteristics",
						{},
						el("depth", {}, 16),
						el("samplerate", {}, 48_000),
					),
				),
				el(
					"outputs",
					{},
					...[1, 2].map((index) =>
						el(
							"group",
							{},
							el("index", {}, index),
							el("numchannels", {}, 1),
							el("downmix", {}, 0),
							el("channel", {}, el("index", {}, index)),
						),
					),
				),
				...layouts.filter(({ track }) => track.kind === "audio").map(trackElement),
			),
		),
		el(
			"timecode",
			{},
			rateElement(rate),
			el("string", {}, formatTimecode({ frames: startFrame, rate, dropFrame })),
			el("frame", {}, startFrame),
			el("displayformat", {}, dropFrame ? "DF" : "NDF"),
		),
		...timeline.markers.map((marker) =>
			el(
				"marker",
				{},
				el("name", {}, marker.name),
				el("comment", {}, marker.note ?? ""),
				el("in", {}, frames(marker.time)),
				el("out", {}, marker.duration > 0 ? frames(marker.time + marker.duration) : -1),
				marker.color && colourElement({ tag: "color", colour: marker.color }),
			),
		),
	);
	return writeXml({ doctype: "xmeml", root: el("xmeml", { version: 5 }, sequence) });
}

function layOutTracks({
	timeline,
	media,
}: {
	timeline: ExchangeTimeline;
	media: Map<string, ExchangeMedia>;
}): TrackLayout[] {
	let nextId = 1;
	const layouts: TrackLayout[] = [];
	const itemsOf = (track: ExchangeTrack, clips: ExchangeClip[]): TrackItem[] =>
		clips.flatMap((clip) => {
			const own: TrackItem = { id: `clipitem-${nextId++}`, clip };
			const arriving = track.transitions.find(({ toId }) => toId === clip.id);
			const leaving = track.transitions.find(({ fromId, toId }) => fromId === clip.id && !toId);
			return [
				...(arriving ? [{ id: "", transition: arriving }] : []),
				own,
				...(leaving ? [{ id: "", transition: leaving }] : []),
			];
		});
	for (const track of timeline.tracks) {
		if (track.kind === "video") {
			layouts.push({ track, items: itemsOf(track, track.clips) });
			continue;
		}
		const channelsOf = (clip: ExchangeClip) =>
			media.get(clip.mediaId ?? "")?.audioChannels === 1 ? 1 : 2;
		const channels = track.clips.some((clip) => channelsOf(clip) === 2) ? 2 : 1;
		for (let channel = 1; channel <= channels; channel++) {
			layouts.push({
				track,
				channel,
				channels,
				items: itemsOf(track, track.clips.filter((clip) => channelsOf(clip) >= channel)),
			});
		}
	}
	return layouts;
}

function collectLinks(layouts: TrackLayout[]): Map<string, LinkMember[]> {
	const links = new Map<string, LinkMember[]>();
	const counts = { video: 0, audio: 0 };
	for (const { track, items } of layouts) {
		const trackindex = ++counts[track.kind];
		for (const [index, { id, clip }] of items.entries()) {
			if (!clip?.linkId) continue;
			const members = links.get(clip.linkId) ?? [];
			members.push({ id, mediatype: track.kind, trackindex, clipindex: index + 1 });
			links.set(clip.linkId, members);
		}
	}
	return links;
}

function parameter({
	id,
	name = id,
	min,
	max,
	value,
	extra = [],
}: {
	id: string;
	name?: string;
	min?: number;
	max?: number;
	value: XmlContent | XmlElement[];
	extra?: XmlContent[];
}): XmlElement {
	return el(
		"parameter",
		{ authoringApp: "PremierePro" },
		el("parameterid", {}, id),
		el("name", {}, name),
		min !== undefined && el("valuemin", {}, min),
		max !== undefined && el("valuemax", {}, max),
		Array.isArray(value) ? el("value", {}, ...value) : el("value", {}, value),
		...extra,
	);
}

const filter = ({
	name,
	id,
	category = "motion",
	mediatype = "video",
	parameters,
}: {
	name: string;
	id: string;
	category?: string;
	mediatype?: "video" | "audio";
	parameters: XmlElement[];
}) =>
	el(
		"filter",
		{},
		el(
			"effect",
			{},
			el("name", {}, name),
			el("effectid", {}, id),
			el("effectcategory", {}, category),
			el("effecttype", {}, category),
			el("mediatype", {}, mediatype),
			el("pproBypass", {}, "false"),
			...parameters,
		),
	);

const point = (x: number, y: number) => [
	el("horiz", {}, decimal(x)),
	el("vert", {}, decimal(y)),
];

function motionFilter({
	scale,
	rotation,
	x,
	y,
}: {
	scale: number;
	rotation: number;
	x: number;
	y: number;
}): XmlElement {
	return filter({
		name: "Basic Motion",
		id: "basic",
		parameters: [
			parameter({ id: "scale", name: "Scale", min: 0, max: 1000, value: decimal(scale * 100) }),
			parameter({ id: "rotation", name: "Rotation", min: -8640, max: 8640, value: decimal(rotation) }),
			parameter({ id: "center", name: "Center", value: point(x, y) }),
			parameter({ id: "centerOffset", name: "Anchor Point", value: point(0, 0) }),
			parameter({ id: "antiflicker", name: "Anti-flicker Filter", min: 0, max: 1, value: 0 }),
		],
	});
}

const opacityFilter = (opacity: number) =>
	filter({
		name: "Opacity",
		id: "opacity",
		parameters: [
			parameter({ id: "opacity", min: 0, max: 100, value: decimal(opacity * 100) }),
		],
	});

function reportStretch({ clip, warnings }: { clip: ExchangeClip; warnings: Warnings }) {
	if (Math.abs(clip.transform.scaleX - clip.transform.scaleY) < 0.0005) return;
	warnings.count({
		key: "stretch",
		describe: ({ count }) =>
			`${plural(count, "clip")} stretched in one direction ${wasWere(count)} scaled evenly instead, because this format has a single size setting.`,
	});
}

function pictureFilters({
	clip,
	file,
	frame,
	warnings,
}: {
	clip: ExchangeClip;
	file: ExchangeMedia;
	frame: ExchangeSize;
	warnings: Warnings;
}): XmlElement[] {
	const fit = fitScale({ media: file.size, frame });
	const { x, y, scaleX, rotation } = clip.transform;
	const own = file.size ?? frame;
	reportStretch({ clip, warnings });
	return [
		...(hasTransform(clip.transform) || Math.abs(fit - 1) > 1e-6
			? [motionFilter({ scale: scaleX * fit, rotation, x: x / own.width, y: y / own.height })]
			: []),
		...(clip.opacity !== 1 ? [opacityFilter(clip.opacity)] : []),
	];
}

function timeRemapFilter({
	clip,
	inPoint,
	outPoint,
	duration,
	mediatype,
}: {
	clip: ExchangeClip;
	inPoint: number;
	outPoint: number;
	duration: number;
	mediatype: "video" | "audio";
}): XmlElement {
	const { speed, reversed } = clip;
	const sourceAt = (frame: number) => decimal((reversed ? duration - frame : frame) * speed);
	const key = (when: number, flag: string) =>
		el(
			"keyframe",
			{},
			el("when", {}, when),
			el("value", {}, sourceAt(when)),
			el("speedvirtualkf", {}, "TRUE"),
			el(flag, {}, "TRUE"),
		);
	return filter({
		name: "Time Remap",
		id: "timeremap",
		mediatype,
		parameters: [
			parameter({ id: "variablespeed", min: 0, max: 1, value: 0 }),
			parameter({ id: "speed", min: -100_000, max: 100_000, value: decimal(speed * 100) }),
			parameter({ id: "reverse", value: bool(Boolean(reversed)) }),
			parameter({ id: "frameblending", value: "FALSE" }),
			parameter({
				id: "graphdict",
				min: 0,
				max: decimal(duration * speed),
				value: 0,
				extra: [
					...(inPoint > 0 ? [key(0, "speedkfstart")] : []),
					key(inPoint, "speedkfin"),
					key(outPoint, "speedkfout"),
					...(duration > outPoint ? [key(duration, "speedkfend")] : []),
					el("interpolation", {}, el("name", {}, "FCPCurve")),
				],
			}),
		],
	});
}

const levelFilter = (volumeDb: number) =>
	filter({
		name: "Audio Levels",
		id: "audiolevels",
		category: "audiolevels",
		mediatype: "audio",
		parameters: [
			parameter({ id: "level", name: "Level", min: 0, max: 3.98109, value: decimal(dbToGain(volumeDb)) }),
		],
	});

function colourElement({ tag, colour }: { tag: string; colour: string }): XmlElement {
	const channel = (at: number) => Number.parseInt(colour.slice(at, at + 2), 16) || 0;
	return el(
		tag,
		{},
		el("alpha", {}, 255),
		el("red", {}, channel(1)),
		el("green", {}, channel(3)),
		el("blue", {}, channel(5)),
	);
}

function titleItem({
	clip,
	id,
	rate,
	size,
	length,
	shownStart,
	shownEnd,
}: {
	clip: ExchangeClip;
	id: string;
	rate: ExchangeRate;
	size: ExchangeSize;
	length: number;
	shownStart: number;
	shownEnd: number;
}): XmlElement {
	const title = clip.title ?? { text: "" };
	const { transform } = clip;
	const plainParameter = (key: string, name: string, value: XmlContent | XmlElement[]) =>
		el(
			"parameter",
			{},
			el("parameterid", {}, key),
			el("name", {}, name),
			Array.isArray(value) ? el("value", {}, ...value) : el("value", {}, value),
		);
	const style = (title.bold ? 1 : 0) + (title.italic ? 2 : 0) + 1;
	const align = { left: 1, center: 2, right: 3 }[title.align ?? "center"];
	return el(
		"generatoritem",
		{ id },
		el("name", {}, clip.name),
		el("enabled", {}, bool(clip.enabled)),
		el("duration", {}, length),
		rateElement(rate),
		el("start", {}, shownStart),
		el("end", {}, shownEnd),
		el("in", {}, 0),
		el("out", {}, length),
		el("anamorphic", {}, "FALSE"),
		el("alphatype", {}, "black"),
		el(
			"effect",
			{},
			el("name", {}, "Text"),
			el("effectid", {}, "Text"),
			el("effectcategory", {}, "Text"),
			el("effecttype", {}, "generator"),
			el("mediatype", {}, "video"),
			plainParameter("str", "Text", title.text.replace(/\r?\n/g, "\r")),
			plainParameter("fontname", "Font", title.fontFamily ?? "Arial"),
			plainParameter("fontsize", "Size", decimal(title.fontSize ?? size.height / 15)),
			plainParameter("fontstyle", "Style", style),
			plainParameter("fontalign", "Alignment", align),
			el(
				"parameter",
				{},
				el("parameterid", {}, "fontcolor"),
				el("name", {}, "Font Color"),
				colourElement({ tag: "value", colour: title.color ?? "#ffffff" }),
			),
			plainParameter("origin", "Origin", point(transform.x / size.width, transform.y / size.height)),
		),
		(transform.scaleX !== 1 || transform.rotation !== 0) &&
			motionFilter({ scale: transform.scaleX, rotation: transform.rotation, x: 0, y: 0 }),
		clip.opacity !== 1 && opacityFilter(clip.opacity),
	);
}
