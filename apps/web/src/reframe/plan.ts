// Works out the whole reframed timeline on plain data. Clips that are the
// picture fill the new canvas and follow what matters in them; what lies over
// the picture keeps its corner; titles go inside the safe area; and what moves
// with another clip goes on moving with it.

import type { ScalarAnimationKey } from "@/animation/types";
import { setChannel } from "@/animation/keyframes";
import { hasExpression } from "@/animation/expression-channel";
import { linkedClips, type Placed } from "@/compositing/clip-link";
import { pictureTracks } from "@/compositing/clips";
import { hasPlace } from "@/compositing/matte";
import { compositingOf } from "@/compositing/types";
import type { Point, Size } from "@/follow/place";
import { bakeSettings } from "@/follow/target-path";
import { DEFAULT_GRAPHIC_SOURCE_SIZE } from "@/graphics/types";
import { mapTracks } from "@/nested/nest";
import { buildTransformFromParams, type Transform } from "@/rendering";
import { resolveTransformAtTime } from "@/rendering/animation-values";
import { getFileTimeAtClipTime } from "@/retime";
import { STICKER_INTRINSIC_SIZE_FALLBACK } from "@/stickers/intrinsic-size";
import type { ImageElement, SceneTracks, TextElement, TimelineElement, VideoElement, VisualElement } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import type { Attention } from "./attention";
import { type Boundary, cutPath, findHolds, type Hold, type Look, pathAt, type PathPoint, pathOf, PLACES, shotsOf } from "./calm-path";
import { fitOf, isWholePicture, middleAt, middleOf, onCanvas, placeOver, type Rect, rectOf, scaleOver, shownRegion, usualScale, type Window, windowIn } from "./geometry";
import { adjustSetting, channelOf, type Settings, tidy } from "./settings";
import type { SafeArea } from "./shapes";
import { keepLook, keepSafe, type MeasureTitle, shrinkFor, type TitleRoom, wrapFor } from "./titles";

/** A clip that shows a file. */
export type FilmedClip = VideoElement | ImageElement;

export interface Picture extends Size {
	/** Set for a timeline shown as a clip. It is reframed itself. */
	isTimeline?: boolean;
	/** The part of a see-through picture that has something in it, in fractions of the picture. */
	content?: Rect;
}

export type PictureOf = (clip: FilmedClip) => Picture | null;

/** What there is to see in a clip. Times in ticks since it starts. */
export interface Sight {
	looks: { time: number; fileSeconds: number; attention: Attention }[];
	/** Where another shot begins. */
	cuts: number[];
}

export interface ReframeReport {
	/** Clips that now fill the new canvas. */
	pictures: number;
	/** Those among them where the picture moves along. */
	moving: number;
	titles: number;
}

interface Canvases {
	from: Size;
	to: Size;
}

/** What happened to a clip, for the ones that move with it: every spot `q` of the canvas went to `q * times + plus`. */
interface Moved {
	element: TimelineElement;
	times: number;
	plus: Point;
	/** What its own scale setting was multiplied by. */
	scaled: number;
}

const X = "transform.positionX";
const Y = "transform.positionY";
const PLACE_PATHS = [X, Y, "transform.scaleX", "transform.scaleY", "transform.rotate"];

const isFilmed = (element: TimelineElement): element is FilmedClip => element.type === "video" || element.type === "image";

export const transformAt = ({ element, localTime }: { element: Pick<VisualElement, "params" | "animations">; localTime: number }): Transform =>
	resolveTransformAtTime({ baseTransform: buildTransformFromParams({ params: element.params }), animations: element.animations, localTime });

/** What a clip shows of itself on the canvas all the time, if it is the picture. Null for anything else. */
export function wholeRegion({ clip, picture, canvas, isOnMain }: { clip: FilmedClip; picture: Picture; canvas: Size; isOnMain: boolean }): Rect | null {
	if (picture.isTimeline || picture.content) return null;
	const isMoving = PLACE_PATHS.some((path) => clip.animations?.[path] !== undefined);
	const steps = isMoving ? Math.min(240, Math.max(2, Math.ceil((clip.duration / TICKS_PER_SECOND) * 6))) : 1;
	const rects = Array.from({ length: steps }, (_, step) => rectOf({ picture, canvas, transform: transformAt({ element: clip, localTime: steps === 1 ? 0 : (clip.duration * step) / (steps - 1) }) }));
	const region = shownRegion({ rects, canvas });
	return region && isWholePicture({ region, canvas, isOnMain }) ? region : null;
}

/** The clips to look at before planning. */
export function clipsToLookAt({ tracks, canvas, pictureOf }: { tracks: SceneTracks; canvas: Size; pictureOf: PictureOf }): FilmedClip[] {
	return pictureTracks(tracks).flatMap((track) =>
		(track.elements as TimelineElement[]).filter((element): element is FilmedClip => {
			if (!isFilmed(element) || compositingOf(element).parent) return false;
			const picture = pictureOf(element);
			return picture !== null && wholeRegion({ clip: element, picture, canvas, isOnMain: track.id === tracks.main.id }) !== null;
		}),
	);
}

export function planReframe({
	tracks,
	from,
	to,
	safe,
	pictureOf,
	sights,
	measure,
}: Canvases & {
	tracks: SceneTracks;
	safe: SafeArea;
	pictureOf: PictureOf;
	/** By clip. One without stays on the middle. */
	sights: ReadonlyMap<string, Sight>;
	measure: MeasureTitle;
}): { tracks: SceneTracks; report: ReframeReport } {
	const canvases = { from, to };
	const placed: Placed[] = pictureTracks(tracks).flatMap((track) => (track.elements as TimelineElement[]).map((element) => ({ trackId: track.id, element })));
	const withPlace = placed.filter((clip): clip is Placed<VisualElement> => hasPlace(clip.element));

	const carrierOf = (element: TimelineElement): VisualElement | null => {
		const { parent } = compositingOf(element);
		return (parent && linkedClips({ link: parent.to, clips: withPlace }).find((piece) => piece.element.id !== element.id)?.element) ?? null;
	};
	const rootOf = (element: VisualElement): VisualElement => {
		const seen = new Set([element.id]);
		for (let root = element; ; ) {
			const carrier = carrierOf(root);
			if (!carrier || seen.has(carrier.id)) return root;
			seen.add(carrier.id);
			root = carrier;
		}
	};

	const regions = new Map<string, Rect>();
	for (const { trackId, element } of placed) {
		const picture = isFilmed(element) ? pictureOf(element) : null;
		const region = isFilmed(element) && picture && wholeRegion({ clip: element, picture, canvas: from, isOnMain: trackId === tracks.main.id });
		if (region) regions.set(element.id, region);
	}
	/** Clips without a place of their own that carry the picture along have to be treated as the picture. */
	const carriesPicture = new Set(withPlace.flatMap(({ element }) => (regions.has(element.id) && rootOf(element) !== element ? [rootOf(element).id] : [])));

	const isRoot = ({ element }: Placed<VisualElement>) => rootOf(element) === element;
	const roots = withPlace.filter(isRoot);
	const paths = findPaths({ clips: roots, regions, pictureOf, sights, canvases });
	const shrinks = shrinkTogether({ titles: roots, canvases, safe, measure });

	const moved = new Map<string, Moved>();
	let moving = 0;
	for (const { element } of roots) {
		const region = regions.get(element.id);
		if (region && isFilmed(element)) {
			const path = paths.get(element.id) ?? [[{ time: 0, value: 0.5, slope: 0 }]];
			if (path.length > 1 || path[0].length > 1) moving++;
			moved.set(element.id, fillWith({ clip: element, picture: pictureOf(element) as Picture, window: windowIn({ region, to }), path, canvases }));
		} else if (carriesPicture.has(element.id)) moved.set(element.id, fillAround({ element, canvases, pictureOf }));
		else if (element.type === "text") moved.set(element.id, placeTitle({ element, shrink: shrinks.get(element.id) ?? 1, canvases, safe, measure }));
		else moved.set(element.id, layOver({ element, canvases, pictureOf }));
	}
	const carry = (element: VisualElement): Moved => {
		const known = moved.get(element.id);
		if (known) return known;
		const carrier = carrierOf(element) as VisualElement;
		const root = moved.get(rootOf(element).id) ?? layOver({ element: rootOf(element), canvases, pictureOf });
		// Before going on, so two clips that hang on each other can't go round for ever.
		moved.set(element.id, { ...root, element });
		const by = carry(carrier);
		const result = takeAlong({ element, root, by, canvases, pictureOf });
		moved.set(element.id, result);
		return result;
	};
	for (const { element } of withPlace) carry(element);

	return {
		tracks: mapTracks(tracks, (elements) => elements.map((element) => moved.get(element.id)?.element ?? element)),
		report: { pictures: regions.size, moving, titles: withPlace.filter(({ element }) => element.type === "text").length },
	};
}

/** The path of every clip that is the picture: for each shot in it, points in seconds since the clip starts. */
function findPaths({
	clips,
	regions,
	pictureOf,
	sights,
	canvases: { from, to },
}: {
	clips: readonly Placed<VisualElement>[];
	regions: ReadonlyMap<string, Rect>;
	pictureOf: PictureOf;
	sights: ReadonlyMap<string, Sight>;
	canvases: Canvases;
}): Map<string, PathPoint[][]> {
	interface Seat {
		clip: FilmedClip;
		window: Window;
		start: number;
		end: number;
	}
	const paths = new Map<string, PathPoint[][]>();
	const secondsOf = (ticks: number) => ticks / TICKS_PER_SECOND;
	const byTrack = Map.groupBy(clips, ({ trackId }) => trackId);
	for (const onTrack of byTrack.values()) {
		const looks: Look[] = [];
		const seats: Seat[] = [];
		for (const { element } of onTrack.toSorted((a, b) => a.element.startTime - b.element.startTime)) {
			const [region, sight, picture] = [regions.get(element.id), sights.get(element.id), isFilmed(element) ? pictureOf(element) : null];
			if (!isFilmed(element) || !region || !picture || !sight || sight.looks.length === 0) continue;
			const window = windowIn({ region, to });
			// Too little room to be worth looking for a place in.
			if (window.room < window.size * 0.02) continue;
			const seat = { clip: element, window, start: secondsOf(element.startTime), end: secondsOf(element.startTime + element.duration) };
			const before = seats.at(-1);
			seats.push(seat);
			looks.push(...looksOf({ ...seat, sight, picture, canvas: from, after: before ? boundaryBetween(before, seat) : "new" }));
		}
		for (const shot of shotsOf(findHolds(looks))) {
			const [begin, end] = [shot[0].from, (shot.at(-1) as Hold).to];
			const during = seats.filter((seat) => Math.min(seat.end, end) - Math.max(seat.start, begin) > 1e-4);
			if (during.length === 0) continue;
			const path = pathOf({ shot, room: during[0].window.room / during[0].window.size });
			for (const { clip, start, end: stop } of during) {
				const part = cutPath({ path, from: Math.max(start, begin), to: Math.min(stop, end) }).map((point) => ({ ...point, time: point.time - start }));
				paths.set(clip.id, [...(paths.get(clip.id) ?? []), part]);
			}
		}
	}
	return paths;
}

function boundaryBetween(before: { clip: FilmedClip; window: Window; end: number }, next: { clip: FilmedClip; window: Window; start: number }): Boundary {
	const frame = 1.5 / 30;
	if (before.clip.type !== "video" || next.clip.type !== "video" || before.clip.mediaId !== next.clip.mediaId || Math.abs(next.start - before.end) > frame) return "new";
	const wasAt = getFileTimeAtClipTime({ footage: before.clip, clipTime: before.clip.duration }) / TICKS_PER_SECOND;
	const isAt = getFileTimeAtClipTime({ footage: next.clip, clipTime: 0 }) / TICKS_PER_SECOND;
	const [a, b] = [before.window, next.window];
	const isSameWindow = a.axis === b.axis && Math.abs(a.room - b.room) < 2 && Math.abs(a.start.x - b.start.x) < 2 && Math.abs(a.start.y - b.start.y) < 2;
	return isSameWindow && Math.abs(wasAt - isAt) < frame ? "same" : "jump";
}

function looksOf({
	clip,
	window,
	start,
	end,
	sight,
	picture,
	canvas,
	after,
}: {
	clip: FilmedClip;
	window: Window;
	start: number;
	end: number;
	sight: Sight;
	picture: Picture;
	canvas: Size;
	after: Boundary;
}): Look[] {
	const times = sight.looks.map(({ time }) => start + time / TICKS_PER_SECOND);
	const cuts = sight.cuts.map((time) => start + time / TICKS_PER_SECOND);
	const borders = times.map((time, index) => {
		if (index === 0) return { at: start, after };
		const cut = cuts.find((at) => at > times[index - 1] && at <= time);
		return cut === undefined ? { at: (times[index - 1] + time) / 2, after: "same" as const } : { at: cut, after: "new" as const };
	});
	return sight.looks.map((look, index) => ({
		time: borders[index].at,
		length: Math.max(0, (borders[index + 1]?.at ?? end) - borders[index].at),
		after: borders[index].after,
		scores: scoresOf({ clip, window, look, picture, canvas }),
	}));
}

/** How much of what draws the eye the window has in it at each place, and how near its middle. */
export function scoresOf({ clip, window, look, picture, canvas }: { clip: FilmedClip; window: Window; look: Sight["looks"][number]; picture: Picture; canvas: Size }): Float32Array {
	const { columns, rows, weights } = look.attention;
	const { axis, start, room, size } = window;
	const across = axis === "x" ? "y" : "x";
	const transform = transformAt({ element: clip, localTime: look.time });
	const stabilizer = clip.type === "video" ? clip.stabilizer : undefined;
	const shown: { at: number; weight: number }[] = [];
	let total = 0;
	for (let cell = 0; cell < weights.length; cell++) {
		const at = { x: ((cell % columns) + 0.5) / columns, y: (Math.floor(cell / columns) + 0.5) / rows };
		const spot = onCanvas({ at, picture, canvas, transform, stabilizer, fileSeconds: look.fileSeconds });
		const along = spot[axis] - start[axis];
		if (along < -size / 2 || along > room + size / 2 || Math.abs(spot[across]) > (across === "x" ? canvas.width : canvas.height) / 2) continue;
		shown.push({ at: along, weight: weights[cell] });
		total += weights[cell];
	}
	const scores = new Float32Array(PLACES);
	if (total <= 0) return scores;
	for (let place = 0; place < PLACES; place++) {
		const middle = (place / (PLACES - 1)) * room;
		let sum = 0;
		for (const { at, weight } of shown) {
			const away = Math.abs(at - middle) / (size / 2);
			if (away < 1) sum += weight * (1 - 0.4 * away * away);
		}
		scores[place] = sum / total;
	}
	return scores;
}

/** Makes a clip fill the new canvas and go along the path. */
function fillWith({ clip, picture, window, path, canvases: { from, to } }: { clip: FilmedClip; picture: Picture; window: Window; path: PathPoint[][]; canvases: Canvases }): Moved {
	const { zoom, axis, room } = window;
	const scaled = (zoom * fitOf({ picture, canvas: from })) / fitOf({ picture, canvas: to });
	const [along, across] = axis === "x" ? [X, Y] : [Y, X];
	const isStill = path.length === 1 && path[0].length === 1;
	const hasFormula = hasExpression(clip.animations?.[along]);
	const place = isStill ? path[0][0].value : longestStay({ path, length: clip.duration / TICKS_PER_SECOND });
	const middle = middleAt(window, place);
	const plus = { x: -middle.x * zoom, y: -middle.y * zoom };

	let settings: Settings = scaleBy({ settings: clip, times: scaled });
	settings = adjustSetting({ settings, path: across, fallback: 0, times: zoom, plus: across === X ? plus.x : plus.y });
	if (isStill || hasFormula) settings = adjustSetting({ settings, path: along, fallback: 0, times: zoom, plus: along === X ? plus.x : plus.y });
	else {
		const startAt = window.start[axis];
		const own = (localTime: number) => transformAt({ element: clip, localTime }).position[axis];
		const valueAt = (seconds: number, at: number) => zoom * (own(Math.round(seconds * TICKS_PER_SECOND)) - startAt - at * room);
		settings = channelOf(clip, along)
			? bakeAlong({ settings, along, path, length: clip.duration / TICKS_PER_SECOND, valueAt })
			: writeAlong({ settings, along, path, times: -zoom * room, plus: zoom * (own(0) - startAt) });
	}
	const first = middleAt(window, path[0][0].value);
	return { element: { ...clip, ...settings }, times: zoom, plus: { x: -first.x * zoom, y: -first.y * zoom }, scaled };
}

function scaleBy({ settings, times }: { settings: Settings; times: number }): Settings {
	const wide = adjustSetting({ settings, path: "transform.scaleX", fallback: 1, times });
	return adjustSetting({ settings: wide, path: "transform.scaleY", fallback: 1, times });
}

/** Where the path is for the longest time. */
function longestStay({ path, length }: { path: readonly PathPoint[][]; length: number }): number {
	const stays = path.flatMap((shot, index) => {
		const end = path[index + 1]?.[0].time ?? length;
		return shot.map(({ time, value }, at) => ({ value, length: (shot[at + 1]?.time ?? end) - time }));
	});
	return stays.reduce((best, stay) => (stay.length > best.length ? stay : best)).value;
}

/** Keyframes a person can take over: one where a move starts, one where it ends. */
function writeAlong({ settings, along, path, times, plus }: { settings: Settings; along: string; path: readonly PathPoint[][]; times: number; plus: number }): Settings {
	const timeOf = (seconds: number) => roundMediaTime({ time: seconds * TICKS_PER_SECOND });
	const keys = path.flatMap((shot, index) =>
		shot.map(({ time, value, slope }, at): ScalarAnimationKey => {
			const handle = (other: PathPoint | undefined, sign: 1 | -1) => {
				if (!other) return undefined;
				const third = Math.abs(other.time - time) / 3;
				return { dt: timeOf(sign * third), dv: tidy(sign * slope * times * third) };
			};
			const isLast = at === shot.length - 1;
			return {
				id: generateUUID(),
				time: timeOf(time),
				value: tidy(value * times + plus),
				leftHandle: handle(shot[at - 1], -1),
				rightHandle: handle(shot[at + 1], 1),
				// Another shot begins on another place at once.
				segmentToNext: isLast && index < path.length - 1 ? "step" : "bezier",
				tangentMode: slope === 0 ? "flat" : "aligned",
			};
		}),
	);
	return {
		params: { ...settings.params, [along]: keys[0].value },
		animations: setChannel({ animations: settings.animations, propertyPath: along, channel: { keys } }),
	};
}

/** For a clip that has keyframes of its own there: both movements together. */
function bakeAlong({
	settings,
	along,
	path,
	length,
	valueAt,
}: {
	settings: Settings;
	along: string;
	path: readonly PathPoint[][];
	length: number;
	valueAt: (seconds: number, place: number) => number;
}): Settings {
	const tick = 1 / TICKS_PER_SECOND;
	const points = path.flatMap((shot, index) => {
		const [begin, end] = [shot[0].time, (path[index + 1]?.[0].time ?? length + tick) - tick];
		const count = Math.max(1, Math.round((end - begin) * 30));
		return Array.from({ length: count + 1 }, (_, step) => {
			const seconds = begin + ((end - begin) * step) / count;
			return { time: Math.round(seconds * TICKS_PER_SECOND), value: valueAt(seconds, pathAt({ path: shot, time: seconds }).value) };
		});
	});
	const { animations, still } = bakeSettings({ animations: settings.animations, settings: [{ propertyPath: along, points, tolerance: 0.75 }] });
	return { params: { ...settings.params, [along]: tidy(points[0].value), ...still }, animations };
}

function sizeOf({ element, pictureOf, canvas }: { element: Exclude<VisualElement, TextElement>; pictureOf: PictureOf; canvas: Size }): Picture {
	if (element.type === "graphic") return { width: DEFAULT_GRAPHIC_SOURCE_SIZE, height: DEFAULT_GRAPHIC_SOURCE_SIZE };
	if (element.type === "sticker") return { width: element.intrinsicWidth ?? STICKER_INTRINSIC_SIZE_FALLBACK, height: element.intrinsicHeight ?? STICKER_INTRINSIC_SIZE_FALLBACK };
	return pictureOf(element) ?? canvas;
}

const halfway = ({ duration }: TimelineElement) => Math.round(duration / 2);

/** Something that lies over the picture, or behind it. */
function layOver({ element, canvases, pictureOf }: { element: VisualElement; canvases: Canvases; pictureOf: PictureOf }): Moved {
	if (element.type === "text") return fillAround({ element, canvases, pictureOf });
	const { from, to } = canvases;
	const picture = sizeOf({ element, pictureOf, canvas: from });
	const transform = transformAt({ element, localTime: halfway(element) });
	const rect = rectOf({ picture, canvas: from, transform });
	if (picture.isTimeline) {
		// Reframed itself, so it has the shape of the new canvas at the same scale.
		const size = { width: (rect.width * to.width) / from.width, height: (rect.height * to.height) / from.height };
		const middle = placeOver({ rect, from, to, size });
		return movedTo({ element, times: usualScale(canvases), scaled: 1, at: transform.position, to: middle });
	}
	const [wide, high] = [rect.width / from.width, rect.height / from.height];
	// A background: it covered the old canvas, so it covers the new one.
	if (wide > 0.97 && high > 0.97 && !picture.content) return fillAround({ element, canvases, pictureOf });
	const seen = picture.content ? contentRect({ content: picture.content, picture, canvas: from, transform }) : rect;
	const times = scaleOver({ rect: seen, ...canvases });
	const middle = placeOver({ rect: seen, from, to, size: { width: seen.width * times, height: seen.height * times } });
	return movedTo({ element, times, scaled: (times * fitOf({ picture, canvas: from })) / fitOf({ picture, canvas: to }), at: middleOf(seen), to: middle });
}

/** Moves and scales a clip so that the spot `at` of the old canvas comes to `to`. */
function movedTo({ element, times, scaled, at, to }: { element: VisualElement; times: number; scaled: number; at: Point; to: Point }): Moved {
	const plus = { x: to.x - at.x * times, y: to.y - at.y * times };
	return { element: { ...element, ...shift({ settings: scaleBy({ settings: element, times: scaled }), times, plus }) }, times, plus, scaled };
}

function shift({ settings, times, plus }: { settings: Settings; times: number; plus: Point }): Settings {
	const across = adjustSetting({ settings, path: X, fallback: 0, times, plus: plus.x });
	return adjustSetting({ settings: across, path: Y, fallback: 0, times, plus: plus.y });
}

/** Everything grows from the middle until the old canvas covers the new one. */
function fillAround({ element, canvases: { from, to }, pictureOf }: { element: VisualElement; canvases: Canvases; pictureOf: PictureOf }): Moved {
	const times = Math.max(to.width / from.width, to.height / from.height);
	const middle = { x: 0, y: 0 };
	if (element.type === "text") return movedTo({ element: keepLook({ element, from, to }), times, scaled: times, at: middle, to: middle });
	const picture = sizeOf({ element, pictureOf, canvas: from });
	return movedTo({ element, times, scaled: (times * fitOf({ picture, canvas: from })) / fitOf({ picture, canvas: to }), at: middle, to: middle });
}

function contentRect({ content, picture, canvas, transform }: { content: Rect; picture: Picture; canvas: Size; transform: Transform }): Rect {
	const corners = [
		[content.left, content.top],
		[content.left + content.width, content.top],
		[content.left, content.top + content.height],
		[content.left + content.width, content.top + content.height],
	].map(([x, y]) => onCanvas({ at: { x, y }, picture, canvas, transform, fileSeconds: 0 }));
	const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
	const [left, top] = [Math.min(...xs), Math.min(...ys)];
	return { left, top, width: Math.max(1, Math.max(...xs) - left), height: Math.max(1, Math.max(...ys) - top) };
}

/** How a title lies around its position, enlarged as its settings say. A turned one gets the box around it. */
function titleRect({ element, canvas, transform, measure }: { element: TextElement; canvas: Size; transform: Transform; measure: MeasureTitle }): Rect {
	const { left, top, width, height } = measure({ element, canvasHeight: canvas.height });
	const angle = (transform.rotate * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const [w, h] = [width * Math.abs(transform.scaleX), height * Math.abs(transform.scaleY)];
	const [x, y] = [(left + width / 2) * transform.scaleX, (top + height / 2) * transform.scaleY];
	const [wide, high] = [w * Math.abs(cos) + h * Math.abs(sin), w * Math.abs(sin) + h * Math.abs(cos)];
	return { left: x * cos - y * sin - wide / 2, top: x * sin + y * cos - high / 2, width: wide, height: high };
}

const roomFor = ({ element, canvases, safe, measure }: { element: TextElement; canvases: Canvases; safe: SafeArea; measure: MeasureTitle }): TitleRoom => {
	const { scaleX, scaleY } = transformAt({ element, localTime: halfway(element) });
	return { scale: { x: Math.max(0.01, Math.abs(scaleX)), y: Math.max(0.01, Math.abs(scaleY)) }, to: canvases.to, safe, usual: usualScale(canvases), measure };
};

/** Titles of one kind on one track, captions above all, stay the same size as each other. */
function shrinkTogether({ titles, canvases, safe, measure }: { titles: readonly Placed<VisualElement>[]; canvases: Canvases; safe: SafeArea; measure: MeasureTitle }): Map<string, number> {
	const kinds = new Map<string, { ids: string[]; shrink: number }>();
	for (const { trackId, element } of titles) {
		if (element.type !== "text") continue;
		const { fontSize, fontFamily, "transform.scaleX": scale } = element.params;
		const key = [trackId, fontSize, fontFamily, scale].join("|");
		const shrink = shrinkFor({ element: keepLook({ element, ...canvases }), room: roomFor({ element, canvases, safe, measure }) });
		const kind = kinds.get(key);
		kinds.set(key, { ids: [...(kind?.ids ?? []), element.id], shrink: Math.min(shrink, kind?.shrink ?? 1) });
	}
	return new Map([...kinds.values()].flatMap(({ ids, shrink }) => ids.map((id) => [id, shrink] as const)));
}

function placeTitle({ element, shrink, canvases, safe, measure }: { element: TextElement; shrink: number; canvases: Canvases; safe: SafeArea; measure: MeasureTitle }): Moved {
	const { from, to } = canvases;
	const transform = transformAt({ element, localTime: halfway(element) });
	const { x, y } = transform.position;
	const was = titleRect({ element, canvas: from, transform, measure });
	const room = roomFor({ element, canvases, safe, measure });
	const fitted = wrapFor({ element: keepLook({ element, from, to }), room, shrink });
	const is = titleRect({ element: fitted, canvas: to, transform, measure });
	const rect = { ...was, left: was.left + x, top: was.top + y };
	const wanted = placeOver({ rect, from, to, size: is });
	const middle = keepSafe({ rect: { left: wanted.x - is.width / 2, top: wanted.y - is.height / 2, width: is.width, height: is.height }, to, safe });
	// Its position is not always its middle: text that starts at the left hangs to the right of it.
	const off = middleOf(is);
	return movedTo({ element: fitted, times: room.usual, scaled: 1, at: transform.position, to: { x: middle.x - off.x, y: middle.y - off.y } });
}

/** A clip that moves with another one does the same as that one, and stays exactly where it was on it. */
function takeAlong({ element, root: { times, plus }, by, canvases: { from, to }, pictureOf }: { element: VisualElement; root: Moved; by: Moved; canvases: Canvases; pictureOf: PictureOf }): Moved {
	const picture = element.type === "text" ? null : sizeOf({ element, pictureOf, canvas: from });
	const scaled = picture ? (times * fitOf({ picture, canvas: from })) / fitOf({ picture, canvas: to }) : times;
	const own = element.type === "text" ? keepLook({ element, from, to }) : element;
	const settings = shift({ settings: scaleBy({ settings: own, times: scaled }), times, plus });
	const { parent } = compositingOf(element);
	const rest = parent && {
		...parent.rest,
		position: { x: tidy(parent.rest.position.x * times + plus.x), y: tidy(parent.rest.position.y * times + plus.y) },
		scaleX: parent.rest.scaleX * by.scaled,
		scaleY: parent.rest.scaleY * by.scaled,
	};
	return { element: { ...own, ...settings, ...(parent && rest && { parent: { ...parent, rest } }) }, times, plus, scaled };
}
