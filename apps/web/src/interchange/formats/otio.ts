// OpenTimelineIO (.otio): plain JSON, as written by the reference library.
// What OTIO has no standard place for goes into metadata: our own block, and
// the block DaVinci Resolve writes for position, size, opacity and volume.

import { baseName, pathFromUrl, toFileUrl } from "../paths";
import {
	framesToTicks,
	isDropFrameRate,
	rateFromFloat,
	rateToFloat,
	ticksToFrames,
} from "../time";
import { describeTransitionType, transitionFromName } from "../transition-names";
import {
	clipEnd,
	createClip,
	ExchangeError,
	FREEZE_SPEED,
	hasTransform,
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
} from "../types";
import type { Warnings } from "../warnings";
import { itemsWithGaps, mediaById } from "../normalize";
import {
	clampVolume,
	createIds,
	flattenNested,
	MAX_NESTING,
	MediaPool,
	reportAnimation,
	reportAudioTransition,
	reportEffect,
	reportGenerator,
	reportNested,
	reportTooDeep,
	reportTransition,
	TrackSet,
} from "./shared";

const OWN = "AS_TIMELINE";
const MAX_JSON_DEPTH = 200;
const RESOLVE = "Resolve_OTIO";

type Json = Record<string, unknown>;

const MARKER_COLOURS: Array<[string, string]> = [
	["RED", "#ff3b30"],
	["PINK", "#ff6fa5"],
	["ORANGE", "#ff9500"],
	["YELLOW", "#ffcc00"],
	["GREEN", "#34c759"],
	["CYAN", "#32ade6"],
	["BLUE", "#007aff"],
	["PURPLE", "#af52de"],
	["MAGENTA", "#ff2d95"],
	["BLACK", "#000000"],
	["WHITE", "#ffffff"],
];

const hexChannels = (hex: string) =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

export function markerColourName(colour: string | undefined): string {
	if (!colour || !/^#[0-9a-f]{6}/i.test(colour)) return "GREEN";
	const wanted = hexChannels(colour);
	const distance = (hex: string) =>
		hexChannels(hex).reduce((sum, value, index) => sum + (value - wanted[index]) ** 2, 0);
	return MARKER_COLOURS.toSorted((a, b) => distance(a[1]) - distance(b[1]))[0][0];
}

export const markerColourFromName = (name: string | undefined) =>
	MARKER_COLOURS.find(([known]) => known === name?.toUpperCase())?.[1];

export function writeOtio({ timeline }: { timeline: ExchangeTimeline }): string {
	const { rate } = timeline;
	const fps = rateToFloat(rate);
	const media = mediaById(timeline.media);
	const frames = (ticks: number) => ticksToFrames(ticks, rate);
	const time = (ticks: number) => ({
		OTIO_SCHEMA: "RationalTime.1",
		rate: fps,
		value: frames(ticks),
	});
	const range = (start: number, duration: number) => ({
		OTIO_SCHEMA: "TimeRange.1",
		start_time: time(start),
		duration: time(duration),
	});
	const item = (name: string, schema: string, extra: Json): Json => ({
		OTIO_SCHEMA: schema,
		metadata: {},
		name,
		effects: [],
		markers: [],
		enabled: true,
		...extra,
	});

	const reference = (clip: ExchangeClip): Json => {
		if (clip.title) {
			return {
				OTIO_SCHEMA: "GeneratorReference.1",
				metadata: {},
				name: clip.name,
				available_range: null,
				available_image_bounds: null,
				generator_kind: "Text",
				parameters: { ...clip.title },
			};
		}
		const file = media.get(clip.mediaId ?? "");
		if (!file) {
			return {
				OTIO_SCHEMA: "MissingReference.1",
				metadata: {},
				name: clip.name,
				available_range: null,
				available_image_bounds: null,
			};
		}
		return {
			OTIO_SCHEMA: "ExternalReference.1",
			metadata: {
				[OWN]: {
					kind: file.kind,
					...(file.reel ? { reel: file.reel } : {}),
					...(file.size ? { width: file.size.width, height: file.size.height } : {}),
					...(file.audioChannels ? { audioChannels: file.audioChannels } : {}),
				},
			},
			name: file.name,
			available_range:
				file.duration === undefined ? null : range(file.timecodeStart ?? 0, file.duration),
			available_image_bounds: null,
			target_url: mediaUrl(file.path ?? file.name),
		};
	};

	const writeClip = (clip: ExchangeClip): Json => {
		const timecodeStart = media.get(clip.mediaId ?? "")?.timecodeStart ?? 0;
		const effects: Json[] = [];
		if (clip.speed !== 1 || clip.reversed) {
			effects.push({
				OTIO_SCHEMA: "LinearTimeWarp.1",
				metadata: {},
				name: "",
				effect_name: "LinearTimeWarp",
				time_scalar: clip.reversed ? -clip.speed : clip.speed,
			});
		}
		effects.push(...resolveEffects({ clip, size: timeline.size }));
		return item(clip.name, "Clip.2", {
			metadata: {
				[OWN]: {
					...(hasTransform(clip.transform) ? { transform: clip.transform } : {}),
					...(clip.opacity !== 1 ? { opacity: clip.opacity } : {}),
					...(clip.audio ? { volumeDb: clip.audio.volumeDb } : {}),
					...(clip.linkId ? { link: clip.linkId } : {}),
				},
				[RESOLVE]: {},
			},
			source_range: range(timecodeStart + clip.sourceStart, clip.duration),
			effects,
			enabled: clip.enabled && !clip.audio?.muted,
			media_references: { DEFAULT_MEDIA: reference(clip) },
			active_media_reference_key: "DEFAULT_MEDIA",
		});
	};

	const writeTrack = (track: ExchangeTrack): Json => {
		const children: Json[] = [];
		for (const entry of itemsWithGaps(track.clips)) {
			if ("gap" in entry) {
				children.push(item("", "Gap.1", { source_range: range(0, entry.gap.duration) }));
				continue;
			}
			const { clip } = entry;
			for (const transition of track.transitions) {
				if (transition.toId === clip.id) children.push(writeTransition(transition));
			}
			children.push(writeClip(clip));
			for (const transition of track.transitions) {
				if (transition.fromId === clip.id && !transition.toId) {
					children.push(writeTransition(transition));
				}
			}
		}
		return item(track.name, "Track.1", {
			source_range: null,
			enabled: track.enabled && !(track.kind === "audio" && track.muted),
			children,
			kind: track.kind === "audio" ? "Audio" : "Video",
		});
	};

	const writeTransition = (transition: ExchangeTrack["transitions"][number]): Json => {
		const names = describeTransitionType(transition.type);
		return {
			OTIO_SCHEMA: "Transition.1",
			metadata: { [OWN]: { type: transition.type } },
			name: names.name,
			in_offset: time(transition.inOffset),
			out_offset: time(transition.outOffset),
			transition_type: transition.type === "fade" ? "SMPTE_Dissolve" : "Custom_Transition",
		};
	};

	const document = {
		OTIO_SCHEMA: "Timeline.1",
		metadata: {
			[OWN]: {
				version: 1,
				dropFrame: timeline.dropFrame,
				...(timeline.size ?? {}),
			},
			[RESOLVE]: { "Resolve OTIO Meta Version": "1.0" },
		},
		name: timeline.name,
		global_start_time: time(timeline.startTimecode),
		tracks: item("tracks", "Stack.1", {
			source_range: null,
			markers: timeline.markers.map((marker) => ({
				OTIO_SCHEMA: "Marker.2",
				metadata: { [OWN]: { color: marker.color ?? null } },
				name: marker.name,
				color: markerColourName(marker.color),
				marked_range: range(marker.time, marker.duration),
				comment: marker.note ?? "",
			})),
			children: timeline.tracks.map(writeTrack),
		}),
	};
	return `${JSON.stringify(document, null, 4)}\n`;
}

const isAbsolute = (path: string) => /^([a-z]:)?[\\/]/i.test(path);

const mediaUrl = (path: string) =>
	isAbsolute(path) ? toFileUrl(path) : path.split("/").map(encodeURIComponent).join("/");

function resolveEffects({
	clip,
	size,
}: {
	clip: ExchangeClip;
	size: ExchangeSize | undefined;
}): Json[] {
	const effect = (name: string, type: number, values: Array<[string, number, number]>) => ({
		OTIO_SCHEMA: "Effect.1",
		metadata: {
			[RESOLVE]: {
				"Effect Name": name,
				Enabled: true,
				Name: name,
				Parameters: values.map(([id, value, fallback]) => ({
					"Default Parameter Value": fallback,
					"Key Frames": {},
					"Parameter ID": id,
					"Parameter Value": value,
					"Variant Type": "Double",
				})),
				Type: type,
			},
		},
		name: "",
		effect_name: "Resolve Effect",
	});
	const { x, y, scaleX, scaleY } = clip.transform;
	const effects: Json[] = [];
	if (hasTransform(clip.transform)) {
		effects.push(
			effect("Transform", 2, [
				["transformationZoomX", scaleX, 1],
				["transformationZoomY", scaleY, 1],
				["transformationPan", size ? x / size.width : 0, 0],
				["transformationTilt", size ? -y / size.height : 0, 0],
			]),
		);
	}
	if (clip.opacity !== 1) {
		effects.push(effect("Composite", 1, [["opacity", clip.opacity * 100, 100]]));
	}
	if (clip.audio && clip.audio.volumeDb !== 0) {
		effects.push(
			effect("Fairlight Clip Volume and Fades", 62, [["volume", clip.audio.volumeDb, 0]]),
		);
	}
	return effects;
}

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown): Json => (isObject(value) ? value : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const number = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined;
const schemaOf = (value: Json) => String(value.OTIO_SCHEMA ?? "").split(".")[0];

function readTime(value: unknown): number | undefined {
	const { value: count, rate } = object(value);
	const exact = rateFromFloat(number(rate) ?? Number.NaN);
	return number(count) !== undefined && exact
		? framesToTicks(count as number, exact)
		: undefined;
}

function readRange(value: unknown): { start: number; duration: number } | undefined {
	const { start_time: start, duration } = object(value);
	const length = readTime(duration);
	return length === undefined ? undefined : { start: readTime(start) ?? 0, duration: length };
}

/** The rate most times in the file are written at. */
function findRate(root: Json): ExchangeRate | null {
	const votes = new Map<number, number>();
	const visit = (value: unknown, depth: number): void => {
		if (depth > 60) return;
		if (Array.isArray(value)) {
			for (const entry of value) visit(entry, depth + 1);
		} else if (isObject(value)) {
			if (schemaOf(value) === "TimeRange") {
				const fps = number(object(value.duration).rate);
				if (fps) votes.set(fps, (votes.get(fps) ?? 0) + 1);
				return;
			}
			for (const [key, entry] of Object.entries(value)) {
				// Media can run at any rate; only the edit's own times count.
				if (key !== "metadata" && !key.startsWith("media_reference")) visit(entry, depth + 1);
			}
		}
	};
	visit(root.tracks, 0);
	const [best] = [...votes].sort((a, b) => b[1] - a[1]);
	const start = number(object(root.global_start_time).rate);
	return rateFromFloat(start ?? best?.[0] ?? Number.NaN);
}

export function listOtioTimelines(root: Json): Json[] {
	if (schemaOf(root) === "Timeline") return [root];
	return list(root.children).flatMap(listOtioTimelines);
}

export function parseOtio(source: string): Json {
	let root: unknown;
	try {
		root = JSON.parse(source);
	} catch {
		throw new ExchangeError("This OpenTimelineIO file is damaged and can't be read.");
	}
	if (!isObject(root)) throw new ExchangeError("This file isn't an OpenTimelineIO timeline.");
	if (isDeeperThan(root, MAX_JSON_DEPTH)) {
		throw new ExchangeError("This OpenTimelineIO file is nested too deeply to be a real timeline.");
	}
	return root;
}

/** Walks level by level, so a hostile file can't exhaust the call stack. */
function isDeeperThan(root: unknown, limit: number): boolean {
	let level: unknown[] = [root];
	for (let depth = 0; level.length > 0; depth++) {
		if (depth > limit) return true;
		const next: unknown[] = [];
		for (const value of level) {
			if (typeof value !== "object" || value === null) continue;
			for (const child of Object.values(value)) {
				if (typeof child === "object" && child !== null) next.push(child);
			}
		}
		level = next;
	}
	return false;
}

export function readOtio({
	timeline: root,
	warnings,
}: {
	timeline: Json;
	warnings: Warnings;
}): ExchangeTimeline {
	const own = object(object(root.metadata)[OWN]);
	const rate = findRate(root) ?? { numerator: 24, denominator: 1 };
	const width = number(own.width);
	const height = number(own.height);
	const pool = new MediaPool();
	const nextId = createIds("clip");
	const context: ReadContext = {
		pool,
		nextId,
		warnings,
		size: width && height ? { width, height } : undefined,
		markers: [],
	};
	const tracks = readStack({ stack: object(root.tracks), context, depth: 0 });
	return {
		name: text(root.name) ?? "Timeline",
		rate,
		dropFrame: typeof own.dropFrame === "boolean" ? own.dropFrame : isDropFrameRate(rate),
		size: context.size,
		startTimecode: readTime(root.global_start_time) ?? 0,
		tracks,
		markers: [
			...list(object(root.tracks).markers).flatMap((marker) => readMarker(marker, 0)),
			...context.markers,
		],
		media: pool.list(),
	};
}

interface ReadContext {
	pool: MediaPool;
	nextId: () => string;
	warnings: Warnings;
	size: ExchangeSize | undefined;
	markers: ExchangeMarker[];
}

function readMarker(marker: Json, offset: number): ExchangeMarker[] {
	const range = readRange(marker.marked_range);
	if (!range) return [];
	const own = object(object(marker.metadata)[OWN]);
	const comment =
		text(marker.comment) ?? text(object(object(marker.metadata).fcp_xml).comment);
	const colour = isObject(marker.color) ? marker.color.name : marker.color;
	return [
		{
			time: Math.max(0, range.start + offset),
			duration: range.duration,
			name: text(marker.name) ?? "",
			note: comment,
			color: text(own.color) ?? markerColourFromName(text(colour)),
		},
	];
}

function readStack({
	stack,
	context,
	depth,
}: {
	stack: Json;
	context: ReadContext;
	depth: number;
}): ExchangeTrack[] {
	const tracks = new TrackSet();
	for (const [index, child] of list(stack.children).entries()) {
		const schema = schemaOf(child);
		if (schema === "Track" || schema === "Sequence") {
			readTrack({ source: child, tracks, order: index, context, depth });
		} else {
			// A clip or stack sitting straight in the stack is a track of its own.
			readTrack({ source: { kind: "Video", children: [child] }, tracks, order: index, context, depth });
		}
	}
	return tracks.list();
}

function readTrack({
	source,
	tracks,
	order,
	context,
	depth,
}: {
	source: Json;
	tracks: TrackSet;
	order: number;
	context: ReadContext;
	depth: number;
}): void {
	const { warnings, nextId } = context;
	const kind = /audio/i.test(String(source.kind ?? "")) ? "audio" : "video";
	const window = readRange(source.source_range);
	const track = tracks.get({ kind, order, name: text(source.name) });
	track.enabled = source.enabled !== false;
	if (kind === "audio") track.muted = !track.enabled;

	let position = -(window?.start ?? 0);
	let previous: ExchangeClip | undefined;
	let pending: ExchangeTrack["transitions"][number] | undefined;

	for (const child of list(source.children)) {
		const schema = schemaOf(child);
		if (schema === "Transition") {
			pending = readTransition({ source: child, kind, warnings });
			if (pending) {
				pending.fromId = previous && clipEnd(previous) === position ? previous.id : undefined;
				track.transitions.push(pending);
			}
			continue;
		}
		const range = readRange(child.source_range);
		if (schema === "Clip") {
			const { clip, length } = readClip({ source: child, range, position, kind, context });
			if (clip) {
				track.clips.push(clip);
				if (pending) pending.toId = clip.id;
			}
			previous = clip;
			position += length;
		} else if (schema === "Stack" || schema === "Track" || schema === "Sequence" || schema === "Timeline") {
			const length = nestedLength({ source: child, range });
			if (depth >= MAX_NESTING) {
				reportTooDeep(warnings);
			} else {
				reportNested(warnings);
				const stack =
					schema === "Stack" ? child : schema === "Timeline" ? object(child.tracks) : { children: [{ ...child, source_range: null }] };
				flattenNested({
					nested: { tracks: readStack({ stack, context, depth: depth + 1 }) } as ExchangeTimeline,
					into: tracks,
					order,
					start: position,
					duration: length,
					sourceStart: range?.start ?? 0,
					enabled: child.enabled !== false,
					nextId,
				});
			}
			previous = undefined;
			position += length;
		} else {
			previous = undefined;
			position += range?.duration ?? 0;
		}
		pending = undefined;
	}

	track.transitions = track.transitions.filter(({ fromId, toId }) => fromId || toId);
	if (window) trimTrack({ track, end: window.duration });
}

function trimTrack({ track, end }: { track: ExchangeTrack; end: number }): void {
	track.clips = track.clips.flatMap((clip) => {
		const start = Math.max(0, clip.start);
		const duration = Math.min(end, clipEnd(clip)) - start;
		if (duration <= 0) return [];
		return [
			{
				...clip,
				start,
				duration,
				sourceStart: Math.round(clip.sourceStart + (start - clip.start) * clip.speed),
			},
		];
	});
}

function nestedLength({
	source,
	range,
}: {
	source: Json;
	range: { duration: number } | undefined;
}): number {
	if (range) return range.duration;
	const inner = schemaOf(source) === "Timeline" ? object(source.tracks) : source;
	const lengths = list(inner.children).map((child) => {
		const schema = schemaOf(child);
		if (schema === "Transition") return 0;
		const own = readRange(child.source_range);
		if (own) return own.duration;
		return schema === "Clip"
			? (readRange(activeReference(child).available_range)?.duration ?? 0)
			: nestedLength({ source: child, range: undefined });
	});
	return schemaOf(inner) === "Stack"
		? Math.max(0, ...lengths)
		: lengths.reduce((sum, length) => sum + length, 0);
}

function activeReference(clip: Json): Json {
	if (clip.media_references) {
		const references = object(clip.media_references);
		const key = text(clip.active_media_reference_key) ?? "DEFAULT_MEDIA";
		return object(references[key] ?? Object.values(references)[0]);
	}
	return object(clip.media_reference);
}

function readTransition({
	source,
	kind,
	warnings,
}: {
	source: Json;
	kind: ExchangeTrack["kind"];
	warnings: Warnings;
}): ExchangeTrack["transitions"][number] | undefined {
	if (kind === "audio") {
		reportAudioTransition(warnings);
		return undefined;
	}
	const own = text(object(object(source.metadata)[OWN]).type);
	const standard = /dissolve/i.test(String(source.transition_type ?? ""));
	const name = text(source.name) ?? text(source.transition_type);
	const found = standard ? { type: "fade", exact: true } : transitionFromName(name);
	if (!own && !found.exact) reportTransition({ warnings, name: name ?? "Unknown" });
	return {
		type: own ?? found.type,
		inOffset: readTime(source.in_offset) ?? 0,
		outOffset: readTime(source.out_offset) ?? 0,
	};
}

function readClip({
	source,
	range,
	position,
	kind,
	context,
}: {
	source: Json;
	range: { start: number; duration: number } | undefined;
	position: number;
	kind: ExchangeTrack["kind"];
	context: ReadContext;
}): { clip?: ExchangeClip; length: number } {
	const { pool, nextId, warnings } = context;
	const reference = activeReference(source);
	const available = readRange(reference.available_range);
	const used = range ?? available ?? { start: 0, duration: 0 };
	const name = text(source.name) ?? text(reference.name) ?? "Clip";
	const settings = readSettings({ source, context, name });

	for (const marker of list(source.markers)) {
		context.markers.push(...readMarker(marker, position - used.start));
	}

	const clip = createClip({
		id: nextId(),
		name,
		start: Math.max(0, position),
		duration: used.duration,
		speed: settings.speed,
		reversed: settings.reversed || undefined,
		enabled: kind === "audio" || source.enabled !== false,
		opacity: settings.opacity,
		transform: settings.transform,
		audio:
			kind === "audio"
				? { volumeDb: settings.volumeDb, muted: source.enabled === false }
				: null,
		linkId: settings.link,
	});

	const schema = schemaOf(reference);
	if (schema === "GeneratorReference") {
		const title = readTitle(object(reference.parameters));
		if (!title) {
			reportGenerator({ warnings, name: text(reference.generator_kind) ?? name });
			return { length: used.duration };
		}
		return { clip: { ...clip, title }, length: used.duration };
	}

	const url = text(reference.target_url) ?? imageSequenceUrl(reference);
	const path = url ? pathFromUrl(url) : undefined;
	const mediaName = path ? baseName(path) : (text(reference.name) ?? name);
	const own = object(object(reference.metadata)[OWN]);
	const media: ExchangeMedia = pool.add({
		key: path ?? `name:${mediaName}`,
		name: mediaName,
		path,
		kind: readKind(own.kind) ?? (kind === "audio" && !path ? "audio" : undefined),
		duration: available?.duration,
		timecodeStart: available?.start,
		rate: rateFromFloat(number(object(object(reference.available_range).duration).rate) ?? Number.NaN) ?? undefined,
		size: number(own.width) && number(own.height) ? { width: own.width as number, height: own.height as number } : undefined,
		reel: text(own.reel),
		audioChannels: number(own.audioChannels),
	});
	return {
		clip: {
			...clip,
			mediaId: media.id,
			sourceStart: Math.max(0, used.start - (media.timecodeStart ?? 0)),
		},
		length: used.duration,
	};
}

const readKind = (value: unknown) =>
	value === "video" || value === "audio" || value === "image" ? value : undefined;

function imageSequenceUrl(reference: Json): string | undefined {
	const base = text(reference.target_url_base);
	if (!base) return undefined;
	const first = String(number(reference.start_frame) ?? 1).padStart(
		number(reference.frame_zero_padding) ?? 0,
		"0",
	);
	return `${base.replace(/\/?$/, "/")}${text(reference.name_prefix) ?? ""}${first}${text(reference.name_suffix) ?? ""}`;
}

function readTitle(parameters: Json): ExchangeTitle | undefined {
	const content = text(parameters.text);
	if (!content) return undefined;
	const align = parameters.align;
	return {
		text: content,
		fontFamily: text(parameters.fontFamily),
		fontSize: number(parameters.fontSize),
		color: text(parameters.color),
		bold: parameters.bold === true || undefined,
		italic: parameters.italic === true || undefined,
		align: align === "left" || align === "right" || align === "center" ? align : undefined,
	};
}

interface ClipSettings {
	speed: number;
	reversed: boolean;
	opacity: number;
	volumeDb: number;
	transform: ExchangeTransform;
	link?: string;
}

function readSettings({
	source,
	context,
	name,
}: {
	source: Json;
	context: ReadContext;
	name: string;
}): ClipSettings {
	const { warnings, size } = context;
	const own = object(object(source.metadata)[OWN]);
	const settings: ClipSettings = {
		speed: 1,
		reversed: false,
		opacity: 1,
		volumeDb: 0,
		transform: { ...IDENTITY_TRANSFORM },
		link: text(own.link),
	};
	for (const effect of list(source.effects)) {
		const schema = schemaOf(effect);
		if (schema === "FreezeFrame") {
			settings.speed = FREEZE_SPEED;
		} else if (schema === "LinearTimeWarp") {
			const scalar = number(effect.time_scalar) ?? 1;
			settings.speed = Math.abs(scalar) || FREEZE_SPEED;
			settings.reversed = scalar < 0;
		} else {
			const resolve = object(object(effect.metadata)[RESOLVE]);
			if ("Effect Name" in resolve) {
				readResolveEffect({ resolve, settings, size, warnings });
			} else {
				reportEffect({ warnings, name: text(effect.effect_name) ?? text(effect.name) ?? name });
			}
		}
	}
	const transform = object(own.transform);
	for (const key of ["x", "y", "scaleX", "scaleY", "rotation"] as const) {
		settings.transform[key] = number(transform[key]) ?? settings.transform[key];
	}
	settings.opacity = Math.min(1, Math.max(0, number(own.opacity) ?? settings.opacity));
	settings.volumeDb = clampVolume(number(own.volumeDb) ?? settings.volumeDb);
	return settings;
}

function readResolveEffect({
	resolve,
	settings,
	size,
	warnings,
}: {
	resolve: Json;
	settings: ClipSettings;
	size: ExchangeSize | undefined;
	warnings: Warnings;
}): void {
	// Resolve lists every built-in section, even ones left at their defaults.
	if (resolve.Enabled === false) return;
	for (const parameter of list(resolve.Parameters)) {
		const keyframes = Object.values(object(parameter["Key Frames"]));
		if (keyframes.length > 1) reportAnimation(warnings);
		const value =
			number(object(keyframes[0]).Value) ?? number(parameter["Parameter Value"]);
		if (value === undefined || value === parameter["Default Parameter Value"]) continue;
		const frame = size ?? { width: 1920, height: 1080 };
		switch (parameter["Parameter ID"]) {
			case "transformationZoomX":
				settings.transform.scaleX = value;
				break;
			case "transformationZoomY":
				settings.transform.scaleY = value;
				break;
			case "transformationPan":
				settings.transform.x = value * frame.width;
				break;
			case "transformationTilt":
				settings.transform.y = -value * frame.height;
				break;
			case "opacity":
				settings.opacity = value / 100;
				break;
			case "volume":
				settings.volumeDb = value;
				break;
			default:
				reportEffect({ warnings, name: text(resolve["Effect Name"]) ?? "Effect" });
		}
	}
}

