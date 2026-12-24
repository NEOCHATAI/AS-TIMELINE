// The frame around a 3D clip in the preview: where its corners end up, and how
// a drag on the picture moves it in space.

import type { ElementBounds } from "@/preview/element-bounds";
import { type Camera, type ClipSpace, placeClip, pointAtDepth, project } from "./camera";

type Point = { x: number; y: number };

export interface Standing {
	camera: Camera;
	space: ClipSpace;
	/** What the clip turns around, in canvas pixels from the top left. */
	pivot: Point;
	/** The clip's corners on the picture, in order around it. */
	outline: Point[];
}

/** Moves flat bounds to where the camera sees them. Null when the clip is behind it. */
export function standUp({
	bounds,
	space,
	pivot,
	camera,
}: {
	bounds: ElementBounds;
	space: ClipSpace;
	pivot: Point;
	camera: Camera;
}): { bounds: ElementBounds; standing: Standing } | null {
	const placement = placeClip({ space, pivot, camera });
	const angle = (bounds.rotation * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const at = (x: number, y: number) =>
		project({
			placement,
			x: bounds.cx + ((x * bounds.width) / 2) * cos - ((y * bounds.height) / 2) * sin,
			y: bounds.cy + ((x * bounds.width) / 2) * sin + ((y * bounds.height) / 2) * cos,
		});
	const centre = at(0, 0);
	const outline = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
	if (!centre || placement.scale <= 0 || outline.some((corner) => !corner)) return null;
	return {
		bounds: { ...bounds, cx: centre.x, cy: centre.y, width: bounds.width * placement.scale, height: bounds.height * placement.scale },
		standing: { camera, space, pivot, outline: outline.filter((corner) => corner !== null) },
	};
}

/** The change in position that takes the clip from one point of the picture to another at its own depth. */
export function dragInSpace({ standing, from, to }: { standing: Standing; from: Point; to: Point }): Point {
	const { camera, space } = standing;
	const [start, end] = [from, to].map((point) => pointAtDepth({ camera, depth: space.depth, ...point }));
	return start && end ? { x: end.x - start.x, y: end.y - start.y } : { x: 0, y: 0 };
}

export function isInside({ outline, x, y }: { outline: readonly Point[]; x: number; y: number }): boolean {
	let inside = false;
	for (const [index, a] of outline.entries()) {
		const b = outline[(index + 1) % outline.length];
		if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
	}
	return inside;
}
