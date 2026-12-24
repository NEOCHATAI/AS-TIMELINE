// Looks through a clip a few times a second and notes what draws the eye. What
// is known about it already counts for more than what the picture suggests: a
// target that was followed, or a subject that was cut out.

import { frameDifference } from "@/analysis/scene-cuts";
import { findScenes } from "@/analysis/find-scenes";
import { matteAt } from "@/cutout/coverage";
import type { MatteFile } from "@/cutout/types";
import type { FollowedTarget } from "@/follow/follow-store";
import { eachVideoFrame, readPicture, type Running } from "@/grading/read-frames";
import type { ColorFrame } from "@/grading/samples";
import type { MediaAsset } from "@/media/types";
import { getClipTimeAtFileTime, getFileTimeAtClipTime } from "@/retime";
import type { ImageElement, VideoElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { type Attention, cellsInBox, cellsOfMatte, focusOn, lookAt, type Seen } from "./attention";
import type { Rect } from "./geometry";
import type { Sight } from "./plan";

const LOOKS_PER_SECOND = 5;
const MAX_SIDE = 128;

/** Moments to look at, in ticks since the clip starts: spread evenly, the first and last frame among them. */
export function lookTimes({ duration }: { duration: number }): number[] {
	const last = Math.max(0, duration - TICKS_PER_SECOND / 60);
	const count = Math.max(1, Math.ceil((last / TICKS_PER_SECOND) * LOOKS_PER_SECOND));
	return Array.from({ length: count + 1 }, (_, index) => Math.round((last * index) / count));
}

/** Neighbouring looks that differ so much that there may be a cut between them. */
export function likelyCuts(differences: readonly number[]): number[] {
	return differences.flatMap((difference, index) => {
		if (index === 0 || difference < 0.08) return [];
		const near = differences.slice(Math.max(1, index - 5), index + 6).toSorted((a, b) => a - b);
		return difference > near[near.length >> 1] * 1.8 || near.length < 3 ? [index] : [];
	});
}

/** When a shot that begins at this moment of the file is first on screen, in ticks since the clip starts. */
export function cutOnTimeline({ clip, fileSeconds, frame }: { clip: VideoElement; fileSeconds: number; frame: number }): number {
	const at = getClipTimeAtFileTime({ footage: clip, fileTime: fileSeconds * TICKS_PER_SECOND }) / frame;
	const isBackwards = getFileTimeAtClipTime({ footage: clip, clipTime: clip.duration }) < getFileTimeAtClipTime({ footage: clip, clipTime: 0 });
	return Math.round((isBackwards ? Math.floor(at + 0.01) + 1 : Math.ceil(at - 0.01)) * frame);
}

export async function lookAtVideo({
	clip,
	asset,
	target,
	frame,
	signal,
	onProgress,
}: {
	clip: VideoElement;
	asset: Pick<MediaAsset, "file" | "proxy" | "mattes">;
	target?: FollowedTarget;
	/** Ticks one frame of the timeline lasts. */
	frame: number;
} & Running): Promise<Sight> {
	const file = asset.proxy ?? asset.file;
	const moments = lookTimes(clip).map((time) => ({ time, fileSeconds: Math.max(0, getFileTimeAtClipTime({ footage: clip, clipTime: time }) / TICKS_PER_SECOND) }));
	const seconds = [...new Set(moments.map(({ fileSeconds }) => fileSeconds))].sort((a, b) => a - b);
	const mattes = clip.cutout?.isInverted ? [] : (asset.mattes ?? []);
	const known = await readMattes({ mattes, model: clip.cutout?.model, seconds, signal });

	const seenAt = new Map<number, Attention>();
	const differences: number[] = [];
	const times: number[] = [];
	let previous: Seen | null = null;
	await eachVideoFrame({
		file,
		seconds,
		maxSide: MAX_SIDE,
		signal,
		onProgress: (share) => onProgress?.(share * 0.95),
		onFrame: ({ frame: picture, index }) => {
			const looked = lookAt({ frame: picture, previous });
			differences.push(previous ? frameDifference(previous.frame.rgba, picture.rgba) : 0);
			times.push(seconds[index]);
			previous = looked.seen;
			seenAt.set(seconds[index], withKnown({ attention: looked.attention, matte: known.get(index), target, fileSeconds: seconds[index] }));
		},
	});

	const cuts: number[] = [];
	for (const index of likelyCuts(differences)) {
		// Every frame around it, to have the cut on the right one.
		const [from, to] = [times[index - 1], times[index]];
		const found = await findScenes({ file, start: Math.max(0, from - 0.6), end: to + 0.3, signal });
		cuts.push(...found.filter((at) => at > from - 1e-3 && at <= to + 1e-3));
	}
	return {
		looks: moments.flatMap(({ time, fileSeconds }) => {
			const attention = seenAt.get(fileSeconds);
			return attention ? [{ time, fileSeconds, attention }] : [];
		}),
		cuts: [...new Set(cuts.map((at) => cutOnTimeline({ clip, fileSeconds: at, frame })))].filter((at) => at > 0 && at < clip.duration).sort((a, b) => a - b),
	};
}

function withKnown({ attention, matte, target, fileSeconds }: { attention: Attention; matte?: ColorFrame; target?: FollowedTarget; fileSeconds: number }): Attention {
	const { columns, rows } = attention;
	if (target) {
		const box = targetAt({ target, fileSeconds });
		if (box) return focusOn({ attention, known: cellsInBox({ columns, rows, ...box }) });
	}
	if (!matte) return attention;
	const cells = cellsOfMatte({ frame: matte, columns, rows });
	// Of a person the upper part matters most.
	return focusOn({ attention, known: cells.map((share, cell) => share * (1.3 - Math.floor(cell / columns) / rows)), trust: 0.8 });
}

/** Where a followed target is, in fractions of the picture. Null when it wasn't followed there, or got lost. */
export function targetAt({ target: { box, track }, fileSeconds }: { target: FollowedTarget; fileSeconds: number }): { x: number; y: number; width: number; height: number } | null {
	const near = track.samples.reduce<(typeof track.samples)[number] | null>((best, sample) => (!best || Math.abs(sample.time - fileSeconds) < Math.abs(best.time - fileSeconds) ? sample : best), null);
	if (!near || Math.abs(near.time - fileSeconds) > 0.25 || near.confidence < 0.3) return null;
	return { x: near.x, y: near.y, width: Math.max(0.03, box.width * near.scale), height: Math.max(0.03, box.height * near.scale) };
}

/** The cut-out at each of the seconds, by their number. */
async function readMattes({ mattes, model, seconds, signal }: { mattes: readonly MatteFile[]; model?: MatteFile["model"]; seconds: readonly number[]; signal?: AbortSignal }): Promise<Map<number, ColorFrame>> {
	const pictures = new Map<number, ColorFrame>();
	const found = seconds.map((time) => (model ? matteAt({ mattes, model, time }) : (matteAt({ mattes, model: "people", time }) ?? matteAt({ mattes, model: "anything", time }))));
	for (const matte of new Set(found)) {
		if (!matte) continue;
		const wanted = seconds.flatMap((time, index) => (found[index] === matte ? [{ index, at: Math.max(0, time - matte.from) }] : []));
		await eachVideoFrame({ file: matte.file, seconds: wanted.map(({ at }) => at), maxSide: 64, signal, onFrame: ({ frame, index }) => pictures.set(wanted[index].index, frame) });
	}
	return pictures;
}

export async function lookAtPicture({ clip, file }: { clip: ImageElement; file: Blob }): Promise<{ sight: Sight; content: Rect | undefined }> {
	const frame = await readPicture({ file, maxSide: MAX_SIDE });
	const { attention } = lookAt({ frame, previous: null });
	return { sight: { looks: [{ time: Math.round(clip.duration / 2), fileSeconds: 0, attention }], cuts: [] }, content: contentOf(frame) };
}

/** The box around what can be seen of a see-through picture, in fractions of it. Undefined for one that fills its frame. */
export function contentOf({ width, height, rgba }: ColorFrame): Rect | undefined {
	let [left, top, right, bottom, empty] = [width, height, 0, 0, 0];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (rgba[(y * width + x) * 4 + 3] < 16) {
				empty++;
				continue;
			}
			[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
		}
	}
	if (empty < width * height * 0.1 || right <= left) return undefined;
	return { left: left / width, top: top / height, width: (right - left) / width, height: (bottom - top) / height };
}
