// Works out how the camera moved, from one frame to the next, by what most of the picture did.

import { findFeatures } from "./features";
import { readGrayFrames } from "./gray-frames";
import { followPoints } from "./optical-flow";
import { buildPyramid, type Pyramid } from "./pyramid";
import { degreesOf, fitRobustSimilarity, scaleOf } from "./similarity";
import type { GrayFrame } from "./types";

/**
 * How the picture's content moved since the frame before: turned and zoomed about the middle of the
 * picture, then shifted by (dx, dy) pixels of the size it was analysed at.
 */
export interface CameraStep {
	time: number;
	dx: number;
	dy: number;
	/** Degrees, clockwise on screen. */
	rotation: number;
	scale: number;
	/** How much of the picture agrees, 0..1. Zero where the movement had to be guessed. */
	confidence: number;
	/** The shot changes here, so nothing carries over from the frame before. */
	isCut?: boolean;
}

export interface CameraPath {
	/** Size the frames were analysed at. */
	width: number;
	height: number;
	/** One per frame, in order; the first one stands still. */
	steps: CameraStep[];
}

const FEATURES = 180;
const LEAST_FEATURES = 110;
const REFRESH_FRAMES = 10;
const LEAST_AGREEING = 8;
/** Pixels at 640 wide. Generous enough for a little depth and rolling shutter. */
const TOLERANCE = 1.5;

const still = (time: number): CameraStep => ({ time, dx: 0, dy: 0, rotation: 0, scale: 1, confidence: 0 });

/** Feed it frames in order, then ask for the path. */
export class CameraFollower {
	private previous: Pyramid | null = null;
	private features: number[] = [];
	private sinceRefresh = 0;
	private lastShift = { x: 0, y: 0 };
	private readonly steps: CameraStep[] = [];
	private size = { width: 0, height: 0 };

	add(frame: GrayFrame): void {
		const pyramid = buildPyramid({ data: frame.gray, width: frame.width, height: frame.height });
		if (!this.previous) {
			this.size = { width: frame.width, height: frame.height };
			this.steps.push({ ...still(frame.time), confidence: 1 });
		} else {
			this.steps.push(this.measure({ from: this.previous, to: pyramid, time: frame.time }));
		}
		this.previous = pyramid;
	}

	path(): CameraPath {
		return { ...this.size, steps: fillGaps(this.steps) };
	}

	private measure({ from, to, time }: { from: Pyramid; to: Pyramid; time: number }): CameraStep {
		if (this.features.length < LEAST_FEATURES * 2 || this.sinceRefresh >= REFRESH_FRAMES) {
			this.refreshFeatures(from);
		}
		this.sinceRefresh++;
		const moved = this.follow({ from, to, guess: this.lastShift });
		// After a sudden stop or start the last movement is a bad place to begin.
		const result = moved ?? this.follow({ from, to, guess: { x: 0, y: 0 } });
		if (!result) {
			this.features = [];
			this.lastShift = { x: 0, y: 0 };
			return { ...still(time), isCut: !looksAlike(from, to) };
		}
		const { similarity, share } = result;
		this.lastShift = { x: similarity.tx, y: similarity.ty };
		return {
			time,
			dx: similarity.tx,
			dy: similarity.ty,
			rotation: degreesOf(similarity),
			scale: scaleOf(similarity),
			confidence: share,
		};
	}

	private follow({ from, to, guess }: { from: Pyramid; to: Pyramid; guess: { x: number; y: number } }) {
		const { width, height } = to[0];
		const { points, ok } = followPoints({ from, to, points: this.features, guess });
		const cx = (width - 1) / 2;
		const cy = (height - 1) / 2;
		const before: number[] = [];
		const after: number[] = [];
		for (let i = 0; i < ok.length; i++) {
			if (!ok[i]) continue;
			before.push(this.features[i * 2] - cx, this.features[i * 2 + 1] - cy);
			after.push(points[i * 2] - cx, points[i * 2 + 1] - cy);
		}
		const tolerance = Math.max(0.75, (TOLERANCE * Math.max(width, height)) / 640);
		const fit = fitRobustSimilarity({ from: before, to: after, tolerance });
		if (!fit || fit.inlierCount < LEAST_AGREEING || fit.share < 0.2) return null;

		// Points that went their own way stay out until the next refresh; they sit on something that moves.
		this.features = [];
		for (let i = 0; i < fit.inliers.length; i++) {
			if (fit.inliers[i]) this.features.push(after[i * 2] + cx, after[i * 2 + 1] + cy);
		}
		return fit;
	}

	private refreshFeatures(pyramid: Pyramid): void {
		// Half size is plenty for choosing spots, and four times quicker.
		const level = Math.min(1, pyramid.length - 1);
		const shrink = 2 ** level;
		const image = pyramid[level];
		const margin = 8 / shrink;
		this.features = findFeatures({
			image,
			region: { left: margin, top: margin, right: image.width - margin, bottom: image.height - margin },
			limit: FEATURES,
			distance: Math.max(3, Math.sqrt((image.width * image.height) / FEATURES) * 0.5),
		}).map((value) => value * shrink);
		this.sinceRefresh = 0;
	}
}

/** Whether two pictures show roughly the same thing, judged at thumbnail size. */
function looksAlike(one: Pyramid, other: Pyramid): boolean {
	const a = one[one.length - 1].data;
	const b = other[other.length - 1].data;
	const mean = (data: Float32Array) => data.reduce((sum, value) => sum + value, 0) / data.length;
	const meanA = mean(a);
	const meanB = mean(b);
	let product = 0;
	let squaresA = 0;
	let squaresB = 0;
	for (let i = 0; i < a.length; i++) {
		product += (a[i] - meanA) * (b[i] - meanB);
		squaresA += (a[i] - meanA) ** 2;
		squaresB += (b[i] - meanB) ** 2;
	}
	return product > 0.4 * Math.sqrt(squaresA * squaresB);
}

/** Frames nothing could be read from (a flash, a blur) get the movement of the frames around them. */
function fillGaps(steps: CameraStep[]): CameraStep[] {
	const known = (index: number) => index > 0 && index < steps.length && steps[index].confidence > 0;
	return steps.map((step, index) => {
		if (index === 0 || step.confidence > 0 || step.isCut) return step;
		let before = index - 1;
		while (before > 0 && !known(before) && !steps[before].isCut) before--;
		let after = index + 1;
		while (after < steps.length && !known(after) && !steps[after].isCut) after++;
		const near = [before, after].filter(known).map((at) => steps[at]);
		if (near.length === 0) return step;
		const mean = (key: "dx" | "dy" | "rotation" | "scale") =>
			near.reduce((sum, one) => sum + one[key], 0) / near.length;
		return { ...step, dx: mean("dx"), dy: mean("dy"), rotation: mean("rotation"), scale: mean("scale") };
	});
}

/** Reads the clip from `start` to `end` (source seconds) and returns how its camera moved. */
export async function analyzeCamera({
	file,
	start,
	end,
	signal,
	onProgress,
}: {
	file: File;
	start: number;
	end: number;
	signal?: AbortSignal;
	onProgress?: (share: number) => void;
}): Promise<CameraPath> {
	const follower = new CameraFollower();
	await readGrayFrames({
		file,
		start,
		end,
		signal,
		onFrame: (frame) => {
			follower.add(frame);
			onProgress?.(Math.min(1, Math.max(0, (frame.time - start) / Math.max(0.001, end - start))));
		},
	});
	onProgress?.(1);
	return follower.path();
}

/** The same, for frames that are already in memory. */
export function analyzeCameraFrames({ frames }: { frames: Iterable<GrayFrame> }): CameraPath {
	const follower = new CameraFollower();
	for (const frame of frames) follower.add(frame);
	return follower.path();
}
