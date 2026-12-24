// Where clips lie on the old canvas, and where they belong on the new one.
// Everything in canvas pixels from the middle of the canvas.

import { afterSteadying, type Point, type Size, steadyingAt, turn } from "@/follow/place";
import type { Transform } from "@/rendering";
import type { ClipStabilizer } from "@/timeline";

export interface Rect {
	left: number;
	top: number;
	width: number;
	height: number;
}

export const middleOf = ({ left, top, width, height }: Rect): Point => ({ x: left + width / 2, y: top + height / 2 });

export const rectAround = ({ x, y }: Point, { width, height }: Size): Rect => ({ left: x - width / 2, top: y - height / 2, width, height });

const wholeCanvas = (canvas: Size): Rect => rectAround({ x: 0, y: 0 }, canvas);

export function overlapOf(a: Rect, b: Rect): Rect | null {
	const [left, top] = [Math.max(a.left, b.left), Math.max(a.top, b.top)];
	const width = Math.min(a.left + a.width, b.left + b.width) - left;
	const height = Math.min(a.top + a.height, b.top + b.height) - top;
	return width > 0 && height > 0 ? { left, top, width, height } : null;
}

export const fitOf = ({ picture, canvas }: { picture: Size; canvas: Size }): number => Math.min(canvas.width / picture.width, canvas.height / picture.height);

/** The upright box around a picture on the canvas. */
export function rectOf({ picture, canvas, transform }: { picture: Size; canvas: Size; transform: Transform }): Rect {
	const fit = fitOf({ picture, canvas });
	const [width, height] = [picture.width * fit * Math.abs(transform.scaleX), picture.height * fit * Math.abs(transform.scaleY)];
	const corners = [turn({ x: width / 2, y: height / 2 }, transform.rotate), turn({ x: width / 2, y: -height / 2 }, transform.rotate)];
	const [x, y] = [Math.max(...corners.map((corner) => Math.abs(corner.x))), Math.max(...corners.map((corner) => Math.abs(corner.y)))];
	return rectAround(transform.position, { width: x * 2, height: y * 2 });
}

/** From a spot in the filmed picture (fractions of it) to the canvas. */
export function onCanvas({
	at,
	picture,
	canvas,
	transform,
	stabilizer,
	fileSeconds,
}: {
	at: Point;
	picture: Size;
	canvas: Size;
	transform: Transform;
	stabilizer?: ClipStabilizer;
	fileSeconds: number;
}): Point {
	const { x, y } = stabilizer ? afterSteadying({ at, picture, steady: steadyingAt({ stabilizer, fileSeconds }) }) : at;
	const fit = fitOf({ picture, canvas });
	const placed = turn({ x: (x - 0.5) * picture.width * fit * transform.scaleX, y: (y - 0.5) * picture.height * fit * transform.scaleY }, transform.rotate);
	return { x: placed.x + transform.position.x, y: placed.y + transform.position.y };
}

/** What of a clip is on the canvas for as long as it lasts. Null when there are moments it isn't. */
export function shownRegion({ rects, canvas }: { rects: readonly Rect[]; canvas: Size }): Rect | null {
	return rects.reduce<Rect | null>((region, rect) => region && overlapOf(region, rect), wholeCanvas(canvas));
}

/** Whether a clip is the picture itself, not something laid over a part of it. */
export function isWholePicture({ region, canvas, isOnMain }: { region: Rect; canvas: Size; isOnMain: boolean }): boolean {
	const [x, y] = [region.width / canvas.width, region.height / canvas.height];
	// Film wider than the canvas has bars above and below, an upright one beside it.
	return Math.max(x, y) > 0.9 && x * y > (isOnMain ? 0.25 : 0.6);
}

/** The part of the old canvas the new one shows: as large as it can be, and free to slide one way. */
export interface Window {
	/** New canvas pixels per old one. */
	zoom: number;
	axis: "x" | "y";
	/** Its middle with the window all the way to the left or top, and how far it can go from there. */
	start: Point;
	room: number;
	/** Its size along the axis. */
	size: number;
}

export function windowIn({ region, to }: { region: Rect; to: Size }): Window {
	const zoom = Math.max(to.width / region.width, to.height / region.height);
	const size = { width: to.width / zoom, height: to.height / zoom };
	const axis = region.width - size.width >= region.height - size.height ? "x" : "y";
	return {
		zoom,
		axis,
		start: { x: region.left + size.width / 2, y: region.top + size.height / 2 },
		room: Math.max(0, axis === "x" ? region.width - size.width : region.height - size.height),
		size: axis === "x" ? size.width : size.height,
	};
}

/** The middle of the window at `place`, 0 to 1. */
export const middleAt = ({ axis, start, room }: Window, place: number): Point => ({ x: start.x + (axis === "x" ? place * room : 0), y: start.y + (axis === "y" ? place * room : 0) });

/** How much larger or smaller something laid over the picture gets: the same share of the canvas's area. */
export const usualScale = ({ from, to }: { from: Size; to: Size }): number => Math.sqrt((to.width * to.height) / (from.width * from.height));

/** The part of each side that is left free, so nothing touches the edge. */
const MARGIN = 0.04;

/** The usual scale, or less where it would no longer fit. */
export function scaleOver({ rect, from, to }: { rect: Rect; from: Size; to: Size }): number {
	const room = 1 - MARGIN * 2;
	return Math.min(usualScale({ from, to }), (to.width * room) / rect.width, (to.height * room) / rect.height);
}

/** Where the middle of something laid over the picture goes when it gets this size: what sat in a corner sits in that corner again. */
export function placeOver({ rect, from, to, size }: { rect: Rect; from: Size; to: Size; size: Size }): Point {
	const { x, y } = middleOf(rect);
	const along = (at: number, was: number, is: number, before: number, after: number) => {
		const free = (before - was) / 2;
		// Outside the canvas on purpose stays outside.
		return free > 0 && Math.abs(at) <= free ? (at / free) * Math.max(0, (after - is) / 2) : at * (after / before);
	};
	return { x: along(x, rect.width, size.width, from.width, to.width), y: along(y, rect.height, size.height, from.height, to.height) };
}
