// Reads Final Cut Pro 7 XML from Premiere, Resolve, Hiero and others. Fields go
// missing in every one of them, so everything has a fallback.

import { baseName, mediaKindFromName, pathFromUrl } from "../paths";
import {
	framesToTicks,
	isDropFrameRate,
	ntscRate,
	rateFromFloat,
	ticksPerFrame,
	wholeRate,
} from "../time";
import { transitionFromName } from "../transition-names";
import {
	createClip,
	ExchangeError,
	FREEZE_SPEED,
	IDENTITY_TRANSFORM,
	type ExchangeClip,
	type ExchangeMarker,
	type ExchangeMedia,
	type ExchangeRate,
	type ExchangeSize,
	type ExchangeTimeline,
	type ExchangeTitle,
	type ExchangeTrack,
	type ExchangeTransform,
	type ExchangeTransition,
} from "../types";
import type { Warnings } from "../warnings";
import { at, childOf, childrenOf, numberAt, textAt, walk, type XmlNode } from "../xml";
import {
	clampVolume,
	createIds,
	flattenNested,
	gainToDb,
	MAX_NESTING,
	MediaPool,
	reportAnimation,
	reportAudioTransition,
	reportEffect,
	reportGenerator,
	reportNested,
	reportRamp,
	reportTooDeep,
	reportTransition,
	TrackSet,
} from "./shared";
import { fitScale } from "./fcp7xml-write";

const PREMIERE_TICKS = 2_116_800;

interface Context {
	files: Map<string, XmlNode>;
	sequences: Map<string, XmlNode>;
	pool: MediaPool;
	nextId: () => string;
	warnings: Warnings;
	/** Nested sequences already read, so nothing is reported twice. */
	nested: Map<XmlNode, ExchangeTimeline>;
}

const isTrue = (text: string | undefined) => /^(true|1)$/i.test(text ?? "");
const isFalse = (text: string | undefined) => /^(false|0)$/i.test(text ?? "");

function readRate(node: XmlNode | undefined): ExchangeRate | undefined {
	const timebase = numberAt(node, "rate", "timebase");
	if (!timebase || timebase < 1) return undefined;
	if (!Number.isInteger(timebase)) return rateFromFloat(timebase) ?? undefined;
	return isTrue(textAt(node, "rate", "ntsc")) ? ntscRate(timebase) : wholeRate(timebase);
}

/** Every sequence that isn't inside another one and has something in it. */
export function listFcp7Sequences(root: XmlNode): XmlNode[] {
	const found: XmlNode[] = [];
	const visit = (node: XmlNode) => {
		if (node.name === "sequence") {
			if (childOf(node, "media")) found.push(node);
			return;
		}
		node.children.forEach(visit);
	};
	visit(root);
	return found;
}

export function readFcp7Xml({
	root,
	sequence,
	warnings,
}: {
	root: XmlNode;
	sequence: XmlNode;
	warnings: Warnings;
}): ExchangeTimeline {
	const files = new Map<string, XmlNode>();
	const sequences = new Map<string, XmlNode>();
	for (const node of walk(root)) {
		const { id } = node.attributes;
		if (!id || node.children.length === 0) continue;
		if (node.name === "file" && !files.has(id)) files.set(id, node);
		if (node.name === "sequence" && childOf(node, "media")) sequences.set(id, node);
	}
	const pool = new MediaPool();
	const context: Context = { files, sequences, pool, nextId: createIds("clip"), warnings, nested: new Map() };
	return { ...readSequence({ node: sequence, context, depth: 0 }), media: pool.list() };
}

function readSequence({
	node,
	context,
	depth,
}: {
	node: XmlNode;
	context: Context;
	depth: number;
}): ExchangeTimeline {
	const video = at(node, "media", "video");
	const format = at(video, "format", "samplecharacteristics");
	const rate = readRate(node) ?? readRate(format);
	if (!rate) throw new ExchangeError("This sequence has no frame rate, so its timing can't be read.");
	const width = numberAt(format, "width");
	const height = numberAt(format, "height");
	const size = width && height ? { width, height } : undefined;
	const tracks = new TrackSet();
	const markers = childrenOf(node, "marker").map((marker) =>
		readMarker({ marker, rate, offset: 0 }),
	);
	for (const kind of ["video", "audio"] as const) {
		const sources = childrenOf(at(node, "media", kind), "track");
		const seen = new Set<string>();
		for (const [index, source] of sources.entries()) {
			readTrack({ source, kind, index, tracks, rate, size, markers, seen, context, depth });
		}
	}
	const startFrame = numberAt(node, "timecode", "frame") ?? 0;
	const displayFormat = textAt(node, "timecode", "displayformat");
	return {
		name: textAt(node, "name") ?? "Sequence",
		rate,
		dropFrame: displayFormat ? displayFormat === "DF" : isDropFrameRate(rate),
		size,
		startTimecode: framesToTicks(Math.max(0, startFrame), rate),
		tracks: tracks.list(),
		markers,
		media: [],
	};
}

function readMarker({
	marker,
	rate,
	offset,
}: {
	marker: XmlNode;
	rate: ExchangeRate;
	offset: number;
}): ExchangeMarker {
	const start = framesToTicks(numberAt(marker, "in") ?? 0, rate);
	const end = numberAt(marker, "out") ?? -1;
	return {
		time: Math.max(0, start + offset),
		duration: end > 0 ? Math.max(0, framesToTicks(end, rate) - start) : 0,
		name: textAt(marker, "name") ?? "",
		note: textAt(marker, "comment"),
		color: readColour(childOf(marker, "color")),
	};
}

function readColour(node: XmlNode | undefined): string | undefined {
	const channels = ["red", "green", "blue"].map((name) => numberAt(node, name));
	if (channels.some((value) => value === undefined)) return undefined;
	return `#${channels
		.map((value) => Math.min(255, Math.max(0, Math.round(value ?? 0))).toString(16).padStart(2, "0"))
		.join("")}`;
}

interface PendingTransition {
	transition: ExchangeTransition;
	start: number;
	end: number;
	alignment: string;
}

function readTrack({
	source,
	kind,
	index,
	tracks,
	rate,
	size,
	markers,
	seen,
	context,
	depth,
}: {
	source: XmlNode;
	kind: ExchangeTrack["kind"];
	index: number;
	tracks: TrackSet;
	rate: ExchangeRate;
	size: ExchangeSize | undefined;
	markers: ExchangeMarker[];
	/** Sounds already placed, so a stereo pair counts once. */
	seen: Set<string>;
	context: Context;
	depth: number;
}): void {
	const { warnings } = context;
	const track = tracks.get({ kind, order: index, name: textAt(source, "name") });
	const enabled = !isFalse(textAt(source, "enabled"));
	if (kind === "audio") track.muted = !enabled;
	else track.enabled = enabled;

	const items = source.children.filter((child) =>
		["clipitem", "generatoritem", "transitionitem"].includes(child.name),
	);
	const transitions = items.map((item) =>
		item.name === "transitionitem" ? readTransition({ item, rate, kind, warnings }) : undefined,
	);

	for (const [position, item] of items.entries()) {
		if (item.name === "transitionitem") continue;
		const before = transitions[position - 1];
		const after = transitions[position + 1];
		const start = numberAt(item, "start") ?? -1;
		const end = numberAt(item, "end") ?? -1;
		const inPoint = Math.max(0, numberAt(item, "in") ?? 0);
		const outPoint = numberAt(item, "out") ?? -1;
		const length = outPoint > inPoint ? outPoint - inPoint : 0;
		let from = start >= 0 ? start : before?.start;
		let to = end >= 0 ? end : after?.end;
		if (from === undefined && to !== undefined) from = to - length;
		if (to === undefined && from !== undefined) to = from + length;
		if (from === undefined || to === undefined || to <= from) continue;

		// Where a transition hides the cut, the app's own rule puts it at the
		// transition's start; the old clip keeps playing underneath.
		const next = items[position + 2];
		const nextStart = numberAt(next, "start") ?? -1;
		let visibleEnd = to;
		if (after && isJoined(after, next)) {
			if (nextStart < 0) visibleEnd = after.start;
			else if (end < 0) visibleEnd = nextStart;
		}
		const startTicks = framesToTicks(from, rate);
		const clip = readItem({
			item,
			kind,
			start: startTicks,
			duration: framesToTicks(visibleEnd, rate) - startTicks,
			frames: to - from,
			inPoint,
			outPoint,
			order: index,
			tracks,
			rate,
			size,
			markers,
			seen,
			context,
			depth,
		});
		if (!clip) continue;
		track.clips.push(clip);
		if (before && clip.start <= framesToTicks(before.end, rate) && before.alignment !== "end-black") {
			before.transition.toId = clip.id;
			before.transition.inOffset = clip.start - framesToTicks(before.start, rate);
			before.transition.outOffset = framesToTicks(before.end, rate) - clip.start;
		}
		if (after && to >= after.start && after.alignment !== "start-black") {
			after.transition.fromId = clip.id;
			const cut = clip.start + clip.duration;
			after.transition.inOffset = cut - framesToTicks(after.start, rate);
			after.transition.outOffset = framesToTicks(after.end, rate) - cut;
		}
	}
	for (const pending of transitions) {
		if (pending && (pending.transition.fromId || pending.transition.toId)) {
			track.transitions.push(pending.transition);
		}
	}
}

/** Whether the clip after a transition actually takes part in it. */
const isJoined = (transition: PendingTransition, next: XmlNode | undefined) =>
	transition.alignment !== "end-black" &&
	next !== undefined &&
	((numberAt(next, "start") ?? -1) < 0 || (numberAt(next, "start") ?? 0) <= transition.end);

function readTransition({
	item,
	rate,
	kind,
	warnings,
}: {
	item: XmlNode;
	rate: ExchangeRate;
	kind: ExchangeTrack["kind"];
	warnings: Warnings;
}): PendingTransition | undefined {
	const start = numberAt(item, "start");
	const end = numberAt(item, "end");
	if (start === undefined || end === undefined || end <= start) return undefined;
	if (kind === "audio") {
		reportAudioTransition(warnings);
	}
	const own = readRate(item) ?? rate;
	const name = textAt(item, "effect", "name") ?? textAt(item, "effect", "effectid");
	const { type, exact } = transitionFromName(name);
	if (!exact && kind === "video") reportTransition({ warnings, name: name ?? "Unknown" });
	const inOwn = (frames: number) =>
		Math.round(framesToTicks(frames, own) / ticksPerFrame(rate));
	return {
		transition: { type, inOffset: 0, outOffset: 0 },
		start: inOwn(start),
		end: inOwn(end),
		alignment: textAt(item, "alignment") ?? "center",
	};
}

interface ItemArguments {
	item: XmlNode;
	kind: ExchangeTrack["kind"];
	start: number;
	duration: number;
	frames: number;
	inPoint: number;
	outPoint: number;
	order: number;
	tracks: TrackSet;
	rate: ExchangeRate;
	size: ExchangeSize | undefined;
	markers: ExchangeMarker[];
	seen: Set<string>;
	context: Context;
	depth: number;
}

function readItem(options: ItemArguments): ExchangeClip | undefined {
	const { item, kind, start, duration, frames, inPoint, outPoint, rate, size, markers, seen, context } = options;
	const { warnings, nextId } = context;
	const name = textAt(item, "name") ?? "Clip";
	const filters = readFilters({ item, warnings });
	const enabled = !isFalse(textAt(item, "enabled"));

	const nested = childOf(item, "sequence");
	if (nested) return readNested({ ...options, nested, speed: filters.speed, enabled });

	const base = createClip({
		id: nextId(),
		name,
		start,
		duration,
		enabled: kind === "audio" || enabled,
		opacity: filters.opacity,
	});

	const title = readTitle({ item, filters, size });
	if (title) return { ...base, title: title.title, transform: title.transform };
	if (item.name === "generatoritem") {
		reportGenerator({ warnings, name: textAt(item, "effect", "name") ?? name });
		return undefined;
	}

	const fileRef = childOf(item, "file");
	const file = (fileRef && context.files.get(fileRef.attributes.id)) ?? fileRef;
	const source = textAt(file, "mediaSource");
	if (source && !textAt(file, "pathurl")) {
		reportGenerator({ warnings, name: source === "Slug" ? "Slug" : name });
		return undefined;
	}

	const media = readFile({ file, item, kind, context, rate });
	const clipRate = readRate(item) ?? media.rate ?? rate;
	const { speed, reversed } = filters;
	const retimed = speed !== 1 || reversed || filters.remap !== undefined;
	const inTicks = framesToTicks(inPoint, clipRate);
	const exactIn = numberAt(item, "pproTicksIn");
	let actualSpeed = speed;
	let sourceStart = inTicks * speed;
	if (filters.remap) {
		const ownFrame = ticksPerFrame(clipRate);
		const out = inPoint + Math.max(1, Math.round((frames * ticksPerFrame(rate)) / ownFrame));
		const first = filters.remap(inPoint);
		const last = filters.remap(out);
		if (filters.isRamp) {
			actualSpeed = Math.abs(last - first) / (out - inPoint) || FREEZE_SPEED;
			reportRamp(warnings);
		}
		sourceStart = Math.min(first, last) * ownFrame;
	} else if (reversed && media.duration !== undefined) {
		sourceStart = media.duration - (inTicks + frames * ticksPerFrame(rate)) * speed;
	} else if (!retimed && outPoint > inPoint) {
		// No speed filter, yet more or less source than timeline: a speed change
		// written by a tool that doesn't know about the filter.
		const used = framesToTicks(outPoint - inPoint, clipRate);
		const shown = framesToTicks(frames, rate);
		if (Math.abs(used - shown) > ticksPerFrame(rate) * 2.5 && media.kind !== "image") {
			actualSpeed = used / shown;
		}
	}
	if (exactIn !== undefined && !reversed) {
		const exact = exactIn / PREMIERE_TICKS;
		const slack = ticksPerFrame(clipRate) * Math.max(1, actualSpeed) * 1.5;
		if (Math.abs(exact - sourceStart) <= slack) sourceStart = exact;
	}
	sourceStart = media.kind === "image" ? 0 : Math.max(0, Math.round(sourceStart));

	if (kind === "audio") {
		const channel = numberAt(item, "sourcetrack", "trackindex") ?? 1;
		const key = [media.id, start, duration, inPoint].join("|");
		if (seen.has(key) && channel > 1) return undefined;
		seen.add(key);
	}

	for (const marker of childrenOf(item, "marker")) {
		const read = readMarker({ marker, rate: clipRate, offset: start - inTicks });
		if (read.time >= start && read.time < start + duration) markers.push(read);
	}

	return {
		...base,
		mediaId: media.id,
		sourceStart,
		speed: actualSpeed,
		reversed: reversed || undefined,
		transform: filters.motion
			? toTransform({ motion: filters.motion, media: media.size, frame: size })
			: IDENTITY_TRANSFORM,
		audio: kind === "audio" ? { volumeDb: filters.volumeDb, muted: !enabled } : null,
		linkId: undefined,
	};
}

function readNested({
	item,
	nested,
	kind,
	start,
	duration,
	inPoint,
	order,
	tracks,
	rate,
	seen,
	context,
	depth,
	speed,
	enabled,
}: ItemArguments & { nested: XmlNode; speed: number; enabled: boolean }): undefined {
	const { warnings, sequences, nextId } = context;
	const { id } = nested.attributes;
	const definition = childOf(nested, "media") ? nested : id ? sequences.get(id) : undefined;
	const key = ["nested", id, start, duration, inPoint].join("|");
	// A stereo nest sits on two audio tracks; its sound belongs here once.
	if (kind === "audio" && seen.has(key)) return undefined;
	seen.add(key);
	if (!definition) {
		reportGenerator({ warnings, name: textAt(item, "name") ?? "Nested sequence" });
		return undefined;
	}
	if (depth >= MAX_NESTING) {
		reportTooDeep(warnings);
		return undefined;
	}
	if (kind === "video") reportNested(warnings);
	const inner =
		context.nested.get(definition) ??
		readSequence({ node: definition, context, depth: depth + 1 });
	context.nested.set(definition, inner);
	flattenNested({
		nested: inner,
		into: tracks,
		order,
		start,
		duration,
		sourceStart: Math.round(framesToTicks(inPoint, readRate(item) ?? rate) * speed),
		speed,
		enabled,
		kinds: [kind],
		nextId,
	});
	return undefined;
}

function readFile({
	file,
	item,
	kind,
	context,
	rate,
}: {
	file: XmlNode | undefined;
	item: XmlNode;
	kind: ExchangeTrack["kind"];
	context: Context;
	rate: ExchangeRate;
}): ExchangeMedia {
	const url = textAt(file, "pathurl");
	const path = url ? pathFromUrl(url) : undefined;
	const name =
		(path && baseName(path)) || textAt(file, "name") || textAt(item, "name") || "Unknown file";
	const own = readRate(file);
	const picture = at(file, "media", "video", "samplecharacteristics");
	const width = numberAt(picture, "width") ?? numberAt(file, "width");
	const height = numberAt(picture, "height") ?? numberAt(file, "height");
	const length = numberAt(file, "duration");
	const startFrame = numberAt(file, "timecode", "frame");
	const hasPicture = Boolean(at(file, "media", "video"));
	const hasSound = Boolean(at(file, "media", "audio"));
	const byName = mediaKindFromName(path ?? name);
	const isStill = byName === "image" || isTrue(textAt(item, "stillframe"));
	const fallback = hasPicture ? "video" : hasSound ? "audio" : (byName ?? kind);
	return context.pool.add({
		key: path ?? file?.attributes.id ?? `name:${name}`,
		name,
		path,
		kind: isStill ? "image" : fallback === "video" && byName === "audio" ? "audio" : fallback,
		rate: own,
		duration:
			length !== undefined && length > 0 && !isStill
				? framesToTicks(length, own ?? rate)
				: undefined,
		timecodeStart:
			startFrame === undefined
				? undefined
				: framesToTicks(startFrame, readRate(childOf(file, "timecode")) ?? own ?? rate),
		reel: textAt(file, "timecode", "reel", "name"),
		size: width && height ? { width, height } : undefined,
		audioChannels: numberAt(file, "media", "audio", "channelcount"),
		sampleRate: numberAt(file, "media", "audio", "samplecharacteristics", "samplerate"),
	});
}

interface Motion {
	scale: number;
	rotation: number;
	x: number;
	y: number;
}

interface Filters {
	motion?: Motion;
	opacity: number;
	volumeDb: number;
	speed: number;
	reversed: boolean;
	/** Source frame for a retimed frame, when the file has a speed graph. */
	remap?: (frame: number) => number;
	isRamp: boolean;
	titleText?: string;
}

function readFilters({ item, warnings }: { item: XmlNode; warnings: Warnings }): Filters {
	const filters: Filters = {
		opacity: 1,
		volumeDb: 0,
		speed: 1,
		reversed: false,
		isRamp: false,
	};
	for (const filter of childrenOf(item, "filter")) {
		const effect = childOf(filter, "effect");
		if (!effect) continue;
		const id = (textAt(effect, "effectid") ?? "").toLowerCase();
		const name = textAt(effect, "name") ?? id;
		if (isFalse(textAt(filter, "enabled")) || isTrue(textAt(effect, "pproBypass"))) continue;
		const parameters = new Map(
			childrenOf(effect, "parameter").map((node) => [
				(textAt(node, "parameterid") ?? textAt(node, "name") ?? "").toLowerCase(),
				node,
			]),
		);
		const value = (key: string) => {
			const node = parameters.get(key);
			const keyframes = childrenOf(node, "keyframe");
			if (keyframes.length > 1) reportAnimation(warnings);
			return childOf(keyframes[0], "value") ?? childOf(node, "value");
		};
		const number = (key: string, fallback: number) => {
			const text = value(key)?.text.trim();
			const parsed = text ? Number(text) : Number.NaN;
			return Number.isFinite(parsed) ? parsed : fallback;
		};
		if (id === "basic" || id === "basic motion") {
			const centre = value("center");
			filters.motion = {
				scale: number("scale", 100) / 100,
				rotation: number("rotation", 0),
				x: numberAt(centre, "horiz") ?? 0,
				y: numberAt(centre, "vert") ?? 0,
			};
		} else if (id === "opacity") {
			filters.opacity = Math.min(1, Math.max(0, number("opacity", 100) / 100));
		} else if (id === "audiolevels") {
			filters.volumeDb = clampVolume(gainToDb(number("level", 1)));
		} else if (id === "timeremap") {
			Object.assign(filters, readSpeed(parameters));
		} else if (id === "graphicandtype") {
			filters.titleText ??= name;
		} else if (id === "audiopan" || id === "graphicgroup") {
			// Centre pan and Premiere's own text wrapper carry nothing to keep.
		} else {
			reportEffect({ warnings, name });
		}
	}
	return filters;
}

function readSpeed(
	parameters: Map<string, XmlNode>,
): Pick<Filters, "speed" | "reversed" | "remap" | "isRamp"> {
	const raw = numberAt(parameters.get("speed"), "value") ?? 100;
	const reversed = isTrue(textAt(parameters.get("reverse"), "value")) || raw < 0;
	// Percent everywhere except Hiero, which writes 0.25 for a quarter speed.
	const amount = Math.abs(raw);
	const speed = (amount < 1 ? amount : amount / 100) || FREEZE_SPEED;
	const points = childrenOf(parameters.get("graphdict"), "keyframe")
		.map((key) => ({ when: numberAt(key, "when"), value: numberAt(key, "value") }))
		.filter((key): key is { when: number; value: number } => key.when !== undefined && key.value !== undefined)
		.sort((a, b) => a.when - b.when)
		.filter((key, index, all) => index === 0 || key.when > all[index - 1].when);
	const isRamp = isTrue(textAt(parameters.get("variablespeed"), "value"));
	if (points.length < 2) return { speed, reversed, isRamp: false };
	const remap = (frame: number) => {
		const next = Math.max(1, points.findIndex(({ when }) => when >= frame));
		const end = points.findIndex(({ when }) => when >= frame) === -1 ? points.length - 1 : next;
		const [a, b] = [points[end - 1], points[end]];
		return a.value + ((frame - a.when) / (b.when - a.when)) * (b.value - a.value);
	};
	return { speed, reversed, remap, isRamp };
}

function toTransform({
	motion,
	media,
	frame,
}: {
	motion: Motion;
	media: ExchangeSize | undefined;
	frame: ExchangeSize | undefined;
}): ExchangeTransform {
	const own = media ?? frame ?? { width: 1920, height: 1080 };
	const scale = clean(motion.scale / fitScale({ media, frame }));
	return {
		x: clean(motion.x * own.width),
		y: clean(motion.y * own.height),
		scaleX: scale,
		scaleY: scale,
		rotation: motion.rotation,
	};
}

/** Undoes the rounding of values that were written with six decimals. */
const clean = (value: number) => Math.round(value * 1000) / 1000 || 0;

function readTitle({
	item,
	filters,
	size,
}: {
	item: XmlNode;
	filters: Filters;
	size: ExchangeSize | undefined;
}): { title: ExchangeTitle; transform: ExchangeTransform } | undefined {
	const frame = size ?? { width: 1920, height: 1080 };
	const motion = filters.motion;
	const placed = (x: number, y: number): ExchangeTransform => ({
		x: clean((x + (motion?.x ?? 0)) * frame.width),
		y: clean((y + (motion?.y ?? 0)) * frame.height),
		scaleX: clean(motion?.scale ?? 1),
		scaleY: clean(motion?.scale ?? 1),
		rotation: motion?.rotation ?? 0,
	});
	if (filters.titleText) {
		return { title: { text: lines(filters.titleText) }, transform: placed(0, 0) };
	}
	const effect = childOf(item, "effect");
	if (item.name !== "generatoritem" || !effect) return undefined;
	const parameters = new Map(
		childrenOf(effect, "parameter").map((node) => [
			(textAt(node, "parameterid") ?? "").toLowerCase(),
			childOf(node, "value"),
		]),
	);
	const text = parameters.get("str")?.text;
	if (!text?.trim()) return undefined;
	const value = (key: string) => {
		const parsed = Number(parameters.get(key)?.text.trim() || Number.NaN);
		return Number.isFinite(parsed) ? parsed : undefined;
	};
	const style = value("fontstyle") ?? 1;
	const origin = parameters.get("origin");
	return {
		title: {
			text: lines(text),
			fontFamily: parameters.get("fontname")?.text.trim() || undefined,
			fontSize: value("fontsize"),
			color: readColour(parameters.get("fontcolor")),
			bold: style === 2 || style === 4 || undefined,
			italic: style === 3 || style === 4 || undefined,
			align: ([undefined, "left", "center", "right"] as const)[value("fontalign") ?? 0],
		},
		transform: placed(numberAt(origin, "horiz") ?? 0, numberAt(origin, "vert") ?? 0),
	};
}

const lines = (text: string) => text.replace(/\r\n?/g, "\n").trim();
