// Follows what is inside a box through a video file, both ways from the moment the box was drawn.

import { readGrayFrames } from "./gray-frames";
import { TargetFollower, type TargetSample } from "./target-follower";
import type { FractionBox, GrayFrame } from "./types";
import { createWorkSlices } from "./work-slices";

export type { TargetSample } from "./target-follower";

export interface TargetTrack {
	/** In order of time, one per frame the target was found in. */
	samples: TargetSample[];
	/** Times at which it was lost. There are no samples from then until it was found again, if it was. */
	lostAt?: number[];
}

const MAX_SIDE = 640;
const MAX_SIDE_SMALL_TARGET = 1280;
/** The target's smaller side should have at least this many pixels to hold on to. */
const TARGET_PIXELS = 40;
/** Video only decodes forwards, so going back is done in pieces that are held in memory. */
const PIECE_BYTES = 64e6;
const PIECE_SECONDS = 4;
/** One bad frame, such as a flash, is a gap in the samples but not worth calling lost. */
const BLIP_SECONDS = 0.2;

export async function trackTarget({
	file,
	start,
	end,
	anchorTime,
	box,
	signal,
	onProgress,
}: {
	file: File;
	start: number;
	end: number;
	anchorTime: number;
	box: FractionBox;
	signal?: AbortSignal;
	onProgress?: (share: number) => void;
}): Promise<TargetTrack> {
	const anchor = Math.min(end, Math.max(start, anchorTime));
	const length = Math.max(0.001, end - start);
	const maxSide = sideFor(box);
	let anchorFrame: GrayFrame | null = null;
	let onward: TargetFollower | null = null;
	const samples: TargetSample[] = [];

	await readGrayFrames({
		file,
		start: anchor,
		// At the very end there still is a frame on screen to start from.
		end: Math.max(end, anchor + 0.001),
		maxSide,
		signal,
		onFrame: (frame) => {
			if (!onward) {
				anchorFrame = frame;
				onward = new TargetFollower({ frame, box });
				samples.push(onward.first);
				return;
			}
			const sample = onward.next(frame);
			if (sample) samples.push(sample);
			onProgress?.(Math.min(1, (frame.time - anchor) / length));
			return !onward.hasGivenUp;
		},
	});
	// Assigned inside the callback, which the type checker can't see.
	const first = anchorFrame as GrayFrame | null;
	const forwards = onward as TargetFollower | null;
	if (!first || !forwards) throw new Error("There is no picture at that moment.");

	const backwards = new TargetFollower({ frame: first, box });
	const frameSeconds = first.duration > 0 ? first.duration : 1 / 30;
	const bytesPerSecond = (first.width * first.height) / frameSeconds;
	const pieceSeconds = Math.min(PIECE_SECONDS, Math.max(0.5, PIECE_BYTES / bytesPerSecond));
	let reached = first.time;
	while (reached > start && !backwards.hasGivenUp) {
		const from = Math.max(start, reached - pieceSeconds);
		const piece: Array<{ time: number; duration: number; gray: Uint8Array; width: number; height: number }> = [];
		await readGrayFrames({
			file,
			start: from,
			end: reached,
			maxSide,
			signal,
			// Bytes instead of floats: a quarter of the memory, and the video had no more precision anyway.
			onFrame: (frame) => {
				if (frame.time < reached) piece.push({ ...frame, gray: roundedBytes(frame.gray) });
			},
		});
		const pause = createWorkSlices({ signal });
		for (const frame of piece.reverse()) {
			const sample = backwards.next({ ...frame, gray: new Float32Array(frame.gray) });
			if (sample) samples.push(sample);
			onProgress?.(Math.min(1, (end - frame.time) / length));
			if (backwards.hasGivenUp) break;
			await pause();
		}
		// The first frame of a piece may have started before it; the next piece must not repeat it.
		reached = Math.min(from, piece[piece.length - 1]?.time ?? from);
	}
	onProgress?.(1);
	return finishTrack({ samples, anchor: first.time, lostAt: [...forwards.lostAt, ...backwards.lostAt] });
}

/** The same, for frames that are already in memory and in order. The box was drawn on frame `anchorIndex`. */
export function trackTargetInFrames({
	frames,
	anchorIndex,
	box,
}: {
	frames: GrayFrame[];
	anchorIndex: number;
	box: FractionBox;
}): TargetTrack {
	const frame = frames[anchorIndex];
	const samples: TargetSample[] = [];
	const lostAt: number[] = [];
	for (const rest of [frames.slice(anchorIndex + 1), frames.slice(0, anchorIndex).reverse()]) {
		const follower = new TargetFollower({ frame, box });
		if (samples.length === 0) samples.push(follower.first);
		for (const next of rest) {
			const sample = follower.next(next);
			if (sample) samples.push(sample);
			if (follower.hasGivenUp) break;
		}
		lostAt.push(...follower.lostAt);
	}
	return finishTrack({ samples, anchor: frame.time, lostAt });
}

function finishTrack({
	samples,
	anchor,
	lostAt,
}: {
	samples: TargetSample[];
	anchor: number;
	lostAt: number[];
}): TargetTrack {
	samples.sort((one, other) => one.time - other.time);
	const losses = [...new Set(lostAt)]
		.filter((time) => {
			// Found again right after, going the way it was being followed?
			const isBlip = samples.some((sample) =>
				time > anchor
					? sample.time > time && sample.time - time < BLIP_SECONDS
					: sample.time < time && time - sample.time < BLIP_SECONDS,
			);
			return !isBlip;
		})
		.sort((one, other) => one - other);
	return losses.length > 0 ? { samples, lostAt: losses } : { samples };
}

/** Small targets are analysed at a larger size, as far as the video has it. */
function sideFor(box: FractionBox): number {
	// The picture's shape isn't known yet; assume its shorter side is about two thirds of the longer.
	const pixels = Math.min(box.width, box.height) * MAX_SIDE * 0.66;
	return Math.round(Math.min(MAX_SIDE_SMALL_TARGET, Math.max(MAX_SIDE, (MAX_SIDE * TARGET_PIXELS) / Math.max(1, pixels))));
}

function roundedBytes(gray: Float32Array): Uint8Array {
	const bytes = new Uint8Array(gray.length);
	for (let i = 0; i < gray.length; i++) bytes[i] = gray[i] + 0.5;
	return bytes;
}
