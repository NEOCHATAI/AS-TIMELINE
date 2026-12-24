// Reads FCPXML from Final Cut Pro (1.3 to 1.13) and DaVinci Resolve. Each item
// has its own clock: `offset` is where it sits on its parent's, `start` is what
// its own reads at that point.

import { baseName, mediaKindFromName, pathFromUrl } from "../paths";
import {
	isDropFrameRate,
	parseRational,
	rateFromFloat,
	ticksPerFrame,
} from "../time";
import { transitionFromName } from "../transition-names";
import {
	clipEnd,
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
	type ExchangeTransform,
} from "../types";
import type { Warnings } from "../warnings";
import { childOf, childrenOf, walk, type XmlNode } from "../xml";
import {
	clampVolume,
	createIds,
	flattenNested,
	MAX_NESTING,
	MediaPool,
	reportAnimation,
	reportEffect,
	reportGenerator,
	reportNested,
	reportRamp,
	reportTooDeep,
	reportTransition,
	TrackSet,
} from "./shared";
import { fitScale } from "./fcp7xml-write";
import { SILENCE_DB } from "./fcpxml-write";

const STORY = new Set([
	"clip",
	"asset-clip",
	"video",
	"audio",
	"title",
	"gap",
	"ref-clip",
	"sync-clip",
	"mc-clip",
	"audition",
	"spine",
]);

interface Context {
	resources: Map<string, XmlNode>;
	styles: Map<string, XmlNode>;
	pool: MediaPool;
	nextId: () => string;
	warnings: Warnings;
	rate: ExchangeRate;
	size: ExchangeSize | undefined;
	markers: ExchangeMarker[];
}

export interface FcpxmlSequence {
	name: string;
	node: XmlNode;
}

export function listFcpxmlSequences(root: XmlNode): FcpxmlSequence[] {
	const projects: FcpxmlSequence[] = [];
	const compounds: FcpxmlSequence[] = [];
	for (const node of walk(root)) {
		const sequence = childOf(node, "sequence");
		if (!sequence) continue;
		const entry = { name: node.attributes.name ?? "Timeline", node: sequence };
		if (node.name === "project") projects.push(entry);
		else if (node.name === "media") compounds.push(entry);
	}
	return projects.length > 0 ? projects : compounds;
}

function readFormat(node: XmlNode | undefined): { rate?: ExchangeRate; size?: ExchangeSize } {
	const { frameDuration, width, height, name = "" } = node?.attributes ?? {};
	const match = /^(\d+)(?:\/(\d+))?s$/.exec(frameDuration ?? "");
	// Resolve and old files may only name a standard format ("…1080p2997").
	const named = /(\d{3,4})[pi](\d{2,4})$/.exec(name);
	const seconds = match ? Number(match[1]) / Number(match[2] ?? 1) : undefined;
	const fps = seconds ? 1 / seconds : named ? Number(named[2]) / (named[2].length > 3 ? 100 : 1) : Number.NaN;
	return {
		rate: rateFromFloat(fps) ?? undefined,
		size: Number(width) && Number(height) ? { width: Number(width), height: Number(height) } : undefined,
	};
}

export function readFcpxml({
	root,
	sequence,
	warnings,
}: {
	root: XmlNode;
	sequence: FcpxmlSequence;
	warnings: Warnings;
}): ExchangeTimeline {
	const resources = new Map<string, XmlNode>();
	const styles = new Map<string, XmlNode>();
	for (const node of childOf(root, "resources")?.children ?? []) {
		if (node.attributes.id) resources.set(node.attributes.id, node);
	}
	for (const node of walk(root)) {
		const style = node.name === "text-style-def" && childOf(node, "text-style");
		if (style && node.attributes.id) styles.set(node.attributes.id, style);
	}
	const { rate, size } = readFormat(resources.get(sequence.node.attributes.format));
	if (!rate) throw new ExchangeError("This project has no frame rate, so its timing can't be read.");
	const pool = new MediaPool();
	const context: Context = {
		resources,
		styles,
		pool,
		nextId: createIds("clip"),
		warnings,
		rate,
		size,
		markers: [],
	};
	const tracks = readSequence({ node: sequence.node, context, depth: 0 });
	const { tcFormat } = sequence.node.attributes;
	return {
		name: sequence.name,
		rate,
		dropFrame: tcFormat ? tcFormat === "DF" : isDropFrameRate(rate),
		size,
		startTimecode: Math.max(0, parseRational(sequence.node.attributes.tcStart) ?? 0),
		tracks: tracks.list(),
		markers: context.markers,
		media: pool.list(),
	};
}

function readSequence({
	node,
	context,
	depth,
}: {
	node: XmlNode;
	context: Context;
	depth: number;
}): TrackSet {
	const tracks = new TrackSet();
	const spine = childOf(node, "spine");
	const start = parseRational(node.attributes.tcStart) ?? 0;
	const first = parseRational(spine?.children[0]?.attributes.offset) ?? 0;
	readStoryline({
		nodes: spine?.children ?? [],
		// Offsets in the main storyline count from the project's start timecode.
		origin: first >= start ? -start : 0,
		lane: 0,
		tracks,
		context,
		depth,
	});
	return tracks;
}

interface Placement {
	lane: number;
	tracks: TrackSet;
	context: Context;
	depth: number;
}

/** Items placed one after another. `origin` turns their offsets into our time. */
function readStoryline({
	nodes,
	origin,
	...placement
}: Placement & { nodes: XmlNode[]; origin: number }): void {
	const { context, lane, tracks } = placement;
	let position = 0;
	let started = false;
	let previous: ExchangeClip | undefined;
	let pending: { start: number; duration: number; type: string; from?: ExchangeClip } | undefined;

	const finish = (next: ExchangeClip | undefined) => {
		if (!pending) return;
		const { from, start, duration, type } = pending;
		pending = undefined;
		if (!from && !next) return;
		const cut = next ? next.start : from ? clipEnd(from) : start;
		tracks.get({ kind: "video", order: lane }).transitions.push({
			type,
			inOffset: Math.max(0, cut - start),
			outOffset: Math.max(0, start + duration - cut),
			fromId: from?.id,
			toId: next?.id,
		});
	};

	for (const node of nodes) {
		if (node.name === "transition") {
			finish(undefined);
			const offset = parseRational(node.attributes.offset);
			pending = {
				start: offset === null ? position : offset + origin,
				duration: parseRational(node.attributes.duration) ?? 0,
				type: readTransitionType({ node, context }),
				from: previous,
			};
			continue;
		}
		if (!STORY.has(node.name)) continue;
		const offset = parseRational(node.attributes.offset);
		const start = offset === null ? (started ? position : Math.max(0, origin)) : offset + origin;
		started = true;
		const { clip, duration } = readItem({ node, start, ...placement });
		finish(clip);
		previous = clip;
		position = start + duration;
	}
	finish(undefined);
}

function readTransitionType({ node, context }: { node: XmlNode; context: Context }): string {
	const effect = childOf(node, "filter-video");
	const name =
		node.attributes.name ??
		effect?.attributes.name ??
		context.resources.get(effect?.attributes.ref ?? "")?.attributes.name;
	const { type, exact } = transitionFromName(name);
	if (!exact) reportTransition({ warnings: context.warnings, name: name ?? "Unknown" });
	return type;
}

/** Final Cut's speed curve: source time for a moment on the clip's own clock. */
function readTimeMap(node: XmlNode): { map: (time: number) => number; isRamp: boolean } | undefined {
	const points = childrenOf(childOf(node, "timeMap"), "timept")
		.map(({ attributes }) => ({
			time: parseRational(attributes.time),
			value: parseRational(attributes.value),
		}))
		.filter((point): point is { time: number; value: number } => point.time !== null && point.value !== null)
		.sort((a, b) => a.time - b.time)
		.filter((point, index, all) => index === 0 || point.time > all[index - 1].time);
	if (points.length < 2) return undefined;
	const slope = (index: number) =>
		(points[index + 1].value - points[index].value) / (points[index + 1].time - points[index].time);
	const map = (time: number) => {
		const after = points.findIndex((point) => point.time >= time);
		const index = Math.min(points.length - 2, Math.max(0, (after === -1 ? points.length : after) - 1));
		return points[index].value + (time - points[index].time) * slope(index);
	};
	const isRamp = points.slice(1, -1).some((_, index) => Math.abs(slope(index + 1) - slope(index)) > 0.01);
	return { map, isRamp };
}

interface Content {
	asset?: XmlNode;
	/** Added to the item's own clock to reach the file's clock. */
	shift: number;
	hasPicture: boolean;
	hasSound: boolean;
}

/** Finds the file a <clip> wraps, however deep Final Cut buried it. */
function findContent({ node, context }: { node: XmlNode; context: Context }): Content | undefined {
	const search = (parent: XmlNode, shift: number, name: "video" | "audio"): Content | undefined => {
		for (const child of parent.children) {
			if (!STORY.has(child.name)) continue;
			const isLaned = child.attributes.lane !== undefined;
			if (isLaned && !(name === "audio" && child.name === "audio")) continue;
			const asset = context.resources.get(child.attributes.ref ?? "");
			const offset = parseRational(child.attributes.offset) ?? 0;
			const start =
				parseRational(child.attributes.start) ??
				(child.name === "gap" || child.name === "clip"
					? offset
					: (parseRational(asset?.attributes.start) ?? 0));
			const inner = shift - offset + start;
			if (child.name === name || child.name === "asset-clip") {
				return { asset, shift: inner, hasPicture: name === "video", hasSound: name === "audio" };
			}
			const found = search(child, inner, name);
			if (found) return found;
		}
		return undefined;
	};
	const picture = search(node, 0, "video");
	const sound = search(node, 0, "audio");
	if (!picture) return sound;
	return { ...picture, hasSound: sound !== undefined && sound.asset === picture.asset };
}

function readItem({
	node,
	start,
	...placement
}: Placement & { node: XmlNode; start: number }): { clip?: ExchangeClip; duration: number } {
	const { context, lane, tracks, depth } = placement;
	const { warnings, resources, nextId } = context;

	if (node.name === "audition") {
		const [choice] = node.children.filter(({ name }) => STORY.has(name));
		return choice ? readItem({ node: choice, start, ...placement }) : { duration: 0 };
	}
	if (node.name === "spine") {
		readStoryline({ nodes: node.children, origin: start, ...placement });
		return { duration: 0 };
	}

	const resource = resources.get(node.attributes.ref ?? "");
	const isDirect = ["asset-clip", "video", "audio"].includes(node.name);
	const assetStart = parseRational(resource?.attributes.start) ?? 0;
	const local = parseRational(node.attributes.start) ?? (isDirect ? assetStart : 0);
	const duration =
		parseRational(node.attributes.duration) ??
		parseRational(resource?.attributes.duration) ??
		parseRational(childOf(resource, "sequence")?.attributes.duration) ??
		0;
	const toOuter = start - local;

	// Whatever is attached to this item has offsets on this item's clock.
	const isWrapper = node.name === "clip" || node.name === "sync-clip";
	const wrapped = node.name === "clip" ? findContent({ node, context }) : undefined;
	for (const child of node.children) {
		// The wrapped file's own sound, not something attached to it.
		if (wrapped?.hasSound && child.name === "audio") continue;
		if (child.name === "marker" || child.name === "chapter-marker") {
			readMarker({ node: child, offset: toOuter, from: start, to: start + duration, context });
		} else if (STORY.has(child.name) && (child.attributes.lane !== undefined || !isWrapper)) {
			const childOffset = parseRational(child.attributes.offset) ?? local;
			readItem({
				node: child,
				start: childOffset + toOuter,
				...placement,
				lane: lane + Number(child.attributes.lane ?? 0),
			});
		}
	}
	if (node.name === "gap" || duration <= 0) return { duration };

	const speedCurve = readTimeMap(node);
	const toSource = speedCurve?.map ?? ((time: number) => time);
	const [first, last] = [toSource(local), toSource(local + duration)];
	const speed = speedCurve
		? (Math.round((Math.abs(last - first) / duration) * 100_000) / 100_000 || FREEZE_SPEED)
		: 1;
	if (speedCurve?.isRamp) reportRamp(warnings);
	const enabled = node.attributes.enabled !== "0";
	const settings = readSettings({ node, context });

	const nested = findNested({ node, resource, context });
	if (nested) {
		if (depth >= MAX_NESTING) {
			reportTooDeep(warnings);
			return { duration };
		}
		if (nested.isSequence) reportNested(warnings);
		const { srcEnable } = nested;
		flattenNested({
			nested: { tracks: nested.read(depth + 1).list() } as ExchangeTimeline,
			into: tracks,
			order: lane,
			audioOrder: soundOrder(lane),
			start,
			duration,
			sourceStart: Math.round(Math.min(first, last) - nested.start),
			speed,
			enabled,
			kinds: srcEnable === "audio" ? ["audio"] : srcEnable === "video" ? ["video"] : ["video", "audio"],
			nextId,
		});
		return { duration };
	}

	const base = createClip({
		id: nextId(),
		name: node.attributes.name ?? resource?.attributes.name ?? "Clip",
		start,
		duration,
		enabled,
		opacity: settings.opacity,
	});

	if (node.name === "title") {
		const title = readTitle({ node, context });
		if (!title) return { duration };
		const { x, y } = titleOffset(node);
		const clip: ExchangeClip = {
			...base,
			title,
			transform: {
				...settings.transform({ size: undefined }),
				x: settings.transform({ size: undefined }).x + x,
				y: settings.transform({ size: undefined }).y + y,
			},
		};
		tracks.get({ kind: "video", order: lane }).clips.push(clip);
		return { clip, duration };
	}

	const content: Content | undefined = isDirect
		? {
				asset: resource,
				shift: 0,
				hasPicture: node.name !== "audio" && node.attributes.srcEnable !== "audio",
				hasSound:
					node.name === "audio" ||
					(node.name === "asset-clip" && node.attributes.srcEnable !== "video"),
			}
		: wrapped;
	if (content?.asset?.name !== "asset") {
		reportGenerator({ warnings, name: content?.asset?.attributes.name ?? base.name });
		return { duration };
	}

	const media = readAsset({ asset: content.asset, context });
	const isPicture = content.hasPicture && media.kind !== "audio";
	const hasSound = content.hasSound && content.asset.attributes.hasAudio !== "0" && media.kind !== "image" &&
		(content.asset.attributes.hasAudio === "1" || media.kind === "audio" || !isDirect || node.name === "audio");
	const silent = settings.volumeDb <= SILENCE_DB;
	const sourceStart = Math.min(first, last) + content.shift - (media.timecodeStart ?? 0);
	const clip: ExchangeClip = {
		...base,
		mediaId: media.id,
		enabled: isPicture ? enabled : true,
		sourceStart: media.kind === "image" ? 0 : Math.max(0, Math.round(sourceStart)),
		speed,
		reversed: last < first || undefined,
		transform: isPicture ? settings.transform({ size: media.size }) : IDENTITY_TRANSFORM,
		audio: hasSound
			? {
					volumeDb: silent ? 0 : clampVolume(settings.volumeDb),
					muted: silent || (!isPicture && !enabled),
				}
			: null,
	};
	if (!isPicture && !clip.audio) return { duration };
	tracks
		.get(isPicture ? { kind: "video", order: lane } : { kind: "audio", order: soundOrder(lane) })
		.clips.push(clip);
	return { clip: isPicture ? clip : undefined, duration };
}

/** Sound below the picture comes first, nearest lane at the top. */
const soundOrder = (lane: number) => (lane <= 0 ? -lane : lane + 0.5);

function readMarker({
	node,
	offset,
	from,
	to,
	context,
}: {
	node: XmlNode;
	offset: number;
	from: number;
	to: number;
	context: Context;
}): void {
	const start = parseRational(node.attributes.start);
	if (start === null) return;
	const time = start + offset;
	if (time < from || time >= to) return;
	const duration = parseRational(node.attributes.duration) ?? 0;
	context.markers.push({
		time,
		duration: duration > ticksPerFrame(context.rate) * 1.01 ? duration : 0,
		name: node.attributes.value ?? "",
		note: node.attributes.note || undefined,
	});
}

function findNested({
	node,
	resource,
	context,
}: {
	node: XmlNode;
	resource: XmlNode | undefined;
	context: Context;
}):
	| { read: (depth: number) => TrackSet; start: number; isSequence: boolean; srcEnable?: string }
	| undefined {
	const { srcEnable } = node.attributes;
	const storyline = (nodes: XmlNode[], origin: number) => (depth: number) => {
		const tracks = new TrackSet();
		// Markers inside a wrapped clip would land in the wrong place.
		readStoryline({ nodes, origin, lane: 0, tracks, context: { ...context, markers: [] }, depth });
		return tracks;
	};
	if (node.name === "ref-clip") {
		const sequence = childOf(resource, "sequence");
		if (!sequence) return undefined;
		return {
			read: (depth) => readSequence({ node: sequence, context: { ...context, markers: [] }, depth }),
			start: parseRational(sequence.attributes.tcStart) ?? 0,
			isSequence: true,
			srcEnable,
		};
	}
	if (node.name === "mc-clip") {
		const multicam = childOf(resource, "multicam");
		const sources = childrenOf(node, "mc-source");
		const source =
			sources.find(({ attributes }) => ["all", "video", undefined].includes(attributes.srcEnable)) ?? sources[0];
		const angles = childrenOf(multicam, "mc-angle");
		const angle =
			angles.find(({ attributes }) => attributes.angleID === source?.attributes.angleID) ?? angles[0];
		if (!angle) return undefined;
		const start = parseRational(multicam?.attributes.tcStart) ?? 0;
		return { read: storyline(angle.children, -start), start, isSequence: true, srcEnable };
	}
	const spine = node.name === "clip" ? childOf(node, "spine") : undefined;
	if (node.name === "sync-clip" || (spine && spine.attributes.lane === undefined)) {
		const inner = spine?.children ?? node.children.filter(({ name, attributes }) => STORY.has(name) && attributes.lane === undefined);
		return { read: storyline(inner, 0), start: 0, isSequence: false, srcEnable };
	}
	return undefined;
}

function readAsset({ asset, context }: { asset: XmlNode; context: Context }): ExchangeMedia {
	const { attributes } = asset;
	const url = attributes.src ?? childrenOf(asset, "media-rep").find(({ attributes: rep }) => rep.src)?.attributes.src;
	const path = url ? pathFromUrl(url) : undefined;
	const name = (path && baseName(path)) || attributes.name || "Unknown file";
	const { rate, size } = readFormat(context.resources.get(attributes.format ?? ""));
	const duration = parseRational(attributes.duration);
	const byName = mediaKindFromName(name);
	const kind = byName === "image" || (attributes.hasVideo === "1" && duration === 0)
		? "image"
		: attributes.hasVideo === "1"
			? "video"
			: attributes.hasAudio === "1"
				? "audio"
				: undefined;
	return context.pool.add({
		key: path ?? `asset:${attributes.id}`,
		name,
		path,
		kind,
		rate: kind === "image" || kind === "audio" ? undefined : rate,
		size: kind === "audio" ? undefined : size,
		duration: duration && kind !== "image" ? duration : undefined,
		timecodeStart: parseRational(attributes.start) ?? undefined,
		audioChannels: Number(attributes.audioChannels) || undefined,
		sampleRate: Number(attributes.audioRate) || undefined,
	});
}

const pair = (text: string | undefined) => {
	if (!text?.trim()) return undefined;
	const [a, b] = text.trim().split(/\s+/).map(Number);
	return Number.isFinite(a) ? { a, b: Number.isFinite(b) ? b : a } : undefined;
};

function readSettings({ node, context }: { node: XmlNode; context: Context }): {
	opacity: number;
	volumeDb: number;
	transform: (args: { size: ExchangeSize | undefined }) => ExchangeTransform;
} {
	const { warnings } = context;
	const frame = context.size ?? { width: 1920, height: 1080 };
	const setting = (owner: XmlNode | undefined, name: string) => {
		const animated = childrenOf(owner, "param").find(({ attributes }) => attributes.name === name);
		const keyframes = childrenOf(childOf(animated, "keyframeAnimation"), "keyframe");
		if (keyframes.length > 1) reportAnimation(warnings);
		return keyframes[0]?.attributes.value ?? animated?.attributes.value ?? owner?.attributes[name];
	};
	for (const { name, attributes } of node.children) {
		if (name === "filter-video" || name === "filter-audio" || name === "filter-video-mask") {
			reportEffect({ warnings, name: attributes.name ?? "Effect" });
		} else if (["adjust-crop", "adjust-corners", "adjust-stabilization"].includes(name)) {
			if (attributes.enabled !== "0") {
				const [, word] = name.split("-");
				reportEffect({ warnings, name: word[0].toUpperCase() + word.slice(1) });
			}
		}
	}
	const move = childOf(node, "adjust-transform");
	const active = move?.attributes.enabled === "0" ? undefined : move;
	const position = pair(setting(active, "position")) ?? { a: 0, b: 0 };
	const scale = pair(setting(active, "scale")) ?? { a: 1, b: 1 };
	const rotation = Number(setting(active, "rotation") ?? 0) || 0;
	const conform = childOf(node, "adjust-conform")?.attributes.type;
	const opacity = Number(setting(childOf(node, "adjust-blend"), "amount") ?? 1);
	const volume = Number.parseFloat(setting(childOf(node, "adjust-volume"), "amount") ?? "0");
	return {
		opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1,
		volumeDb: Number.isFinite(volume) ? volume : SILENCE_DB,
		transform: ({ size }) => {
			const fit = fitScale({ media: size, frame });
			const fill = size ? Math.max(frame.width / size.width, frame.height / size.height) : fit;
			const base = conform === "fill" ? fill / fit : conform === "none" ? 1 / fit : 1;
			return {
				x: tidy((position.a / 100) * frame.height),
				y: tidy((-position.b / 100) * frame.height),
				scaleX: tidy(scale.a * base),
				scaleY: tidy(scale.b * base),
				rotation: tidy(-rotation),
			};
		},
	};
}

const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;

/** Final Cut's stock titles keep their place in a "Position" setting, in pixels. */
function titleOffset(node: XmlNode): { x: number; y: number } {
	const position = pair(
		childrenOf(node, "param").find(({ attributes }) => attributes.name === "Position")?.attributes.value,
	);
	return position ? { x: position.a, y: -position.b } : { x: 0, y: 0 };
}

function readTitle({ node, context }: { node: XmlNode; context: Context }): ExchangeTitle | undefined {
	const runs = childrenOf(node, "text").map((text) =>
		text.children.length > 0
			? childrenOf(text, "text-style").map((run) => run.text).join("")
			: text.text,
	);
	const content = runs.join("\n").replace(/\r\n?/g, "\n").trim();
	if (!content) return undefined;
	const ref = childOf(childOf(node, "text"), "text-style")?.attributes.ref;
	const style = context.styles.get(ref ?? "")?.attributes ?? {};
	const face = style.fontFace?.toLowerCase() ?? "";
	const align = style.alignment;
	return {
		text: content,
		fontFamily: style.font,
		fontSize: Number(style.fontSize) || undefined,
		color: fromFloats(style.fontColor),
		bold: style.bold === "1" || face.includes("bold") || undefined,
		italic: style.italic === "1" || /italic|oblique/.test(face) || undefined,
		align: align === "left" || align === "right" || align === "center" ? align : undefined,
	};
}

function fromFloats(text: string | undefined): string | undefined {
	const channels = text?.trim().split(/\s+/).slice(0, 3).map(Number);
	if (channels?.length !== 3 || channels.some((value) => !Number.isFinite(value))) return undefined;
	return `#${channels
		.map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, "0"))
		.join("")}`;
}
