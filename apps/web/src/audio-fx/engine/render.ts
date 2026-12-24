import { applyAudioMastering, MASTERING_LOOKAHEAD_SECONDS, isTooLoud } from "@/media/audio-mastering";
import type { StereoBlock } from "../dsp/sample-source";
import { AudioFilePool } from "./file-source";
import { mixPlan } from "./mix";
import { openClip } from "./open-clip";
import type { MixPlan } from "./plan";

const DEFAULT_CHUNK_SECONDS = 10;
/** The limiter has long forgotten anything older than this. */
const MASTERING_RUN_UP_SECONDS = 1.5;

export interface RenderOptions {
	plan: MixPlan;
	/** Seconds on the timeline. */
	start: number;
	end: number;
	sampleRate: number;
	files?: AudioFilePool;
	onProgress?: (progress: number) => void;
}

/**
 * The finished mix in pieces of `chunkSeconds`, exactly as the preview plays
 * it. Pieces join into the same sound whatever their size.
 */
export async function* renderPlanChunks({
	plan,
	start,
	end,
	sampleRate,
	files: sharedFiles,
	onProgress,
	chunkSeconds = DEFAULT_CHUNK_SECONDS,
}: RenderOptions & { chunkSeconds?: number }): AsyncGenerator<AudioBuffer, void, void> {
	const startFrame = Math.round(start * sampleRate);
	const endFrame = Math.max(startFrame + 1, Math.round(end * sampleRate));
	const chunkFrames = Math.max(1, Math.round(chunkSeconds * sampleRate));
	const lookahead = Math.ceil(MASTERING_LOOKAHEAD_SECONDS * sampleRate) + 1;
	const runUp = Math.round(MASTERING_RUN_UP_SECONDS * sampleRate);
	const files = sharedFiles ?? new AudioFilePool();

	// Unlimited sound: what the limiter still needs from before, then what is next.
	let held: StereoBlock = { left: new Float32Array(0), right: new Float32Array(0) };
	// A part of the timeline needs the sound around it too, or its first moments
	// would be limited differently from the same moments in a whole render.
	const mixFrom = Math.max(0, startFrame - runUp);
	let heldFrom = mixFrom;
	let done = startFrame;
	const finish = async (until: number): Promise<AudioBuffer> => {
		const from = done - heldFrom;
		const to = until - heldFrom;
		const block = isTooLoud(held)
			? await applyAudioMastering({ block: held, sampleRate, from, to })
			: { left: held.left.subarray(from, to), right: held.right.subarray(from, to) };
		const buffer = new AudioBuffer({ numberOfChannels: 2, length: to - from, sampleRate });
		buffer.copyToChannel(block.left as Float32Array<ArrayBuffer>, 0);
		buffer.copyToChannel(block.right as Float32Array<ArrayBuffer>, 1);
		done = until;
		const keepFrom = Math.max(heldFrom, done - runUp);
		held = {
			left: held.left.slice(keepFrom - heldFrom),
			right: held.right.slice(keepFrom - heldFrom),
		};
		heldFrom = keepFrom;
		onProgress?.((done - startFrame) / (endFrame - startFrame));
		return buffer;
	};

	try {
		const mix = mixPlan({
			plan,
			range: { startFrame: mixFrom, endFrame: endFrame + lookahead },
			sampleRate,
			chunkFrames,
			open: (clip) => openClip({ clip, files, sampleRate }),
		});
		for await (const block of mix) {
			held = { left: join(held.left, block.left), right: join(held.right, block.right) };
			const ready = heldFrom + held.left.length - lookahead;
			if (ready - done >= chunkFrames && done + chunkFrames <= endFrame) {
				yield await finish(done + chunkFrames);
			}
		}
		while (done < endFrame) yield await finish(Math.min(endFrame, done + chunkFrames));
	} finally {
		if (!sharedFiles) files.dispose();
	}
}

/** The finished mix in one piece. */
export async function renderPlan(options: RenderOptions): Promise<AudioBuffer> {
	const { start, end, sampleRate } = options;
	const length = Math.max(1, Math.round(end * sampleRate) - Math.round(start * sampleRate));
	const whole = new AudioBuffer({ numberOfChannels: 2, length, sampleRate });
	let offset = 0;
	for await (const chunk of renderPlanChunks(options)) {
		for (const channel of [0, 1]) whole.copyToChannel(chunk.getChannelData(channel), channel, offset);
		offset += chunk.length;
	}
	return whole;
}

function join(a: Float32Array, b: Float32Array): Float32Array {
	const out = new Float32Array(a.length + b.length);
	out.set(a);
	out.set(b, a.length);
	return out;
}
