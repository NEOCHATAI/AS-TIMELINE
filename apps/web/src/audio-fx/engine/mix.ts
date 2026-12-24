// Mixes a plan in fixed-size pieces, as fast as it can be read. Every clip
// carries its effects from piece to piece, so the size of a piece never shows
// and memory stays flat however long the film is.

import { tailSeconds } from "../clip-processor";
import type { ClipStream } from "../clip-stream";
import { type PanMatrix, panMatrix } from "../dsp/levels";
import type { StereoBlock } from "../dsp/sample-source";
import { faderGain } from "../track-audio";
import type { ClipPlan, MixPlan } from "./plan";

const YIELD_MS = 12;

/** Lets the app draw a frame in between, so a long export doesn't freeze it. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Voice {
	clip: ClipPlan;
	matrix: PanMatrix;
	gain: number;
	stream: ClipStream | null;
}

export interface MixRange {
	/** Output frames, counted from the start of the timeline. */
	startFrame: number;
	endFrame: number;
}

export async function* mixPlan({
	plan,
	range: { startFrame, endFrame },
	sampleRate,
	chunkFrames,
	open,
}: {
	plan: MixPlan;
	range: MixRange;
	sampleRate: number;
	chunkFrames: number;
	/** Null for a clip that can't be read; it is left out. */
	open: (clip: ClipPlan) => Promise<ClipStream | null>;
}): AsyncGenerator<StereoBlock, void, void> {
	const tracks = new Map(plan.tracks.map((track) => [track.id, track]));
	const master = faderGain(plan.masterVolumeDb);
	let waiting = plan.clips
		.filter(({ timing }) => timing.start * sampleRate < endFrame)
		.sort((a, b) => a.timing.start - b.timing.start)
		.map((clip): Voice => {
			const track = tracks.get(clip.trackId);
			return {
				clip,
				matrix: panMatrix(track?.pan ?? 0),
				gain: faderGain(track?.volumeDb ?? 0) * master,
				stream: null,
			};
		});
	let playing: Voice[] = [];
	let lastBreath = performance.now();
	try {
		for (let frame = startFrame; frame < endFrame; frame += chunkFrames) {
			const length = Math.min(chunkFrames, endFrame - frame);
			const mix = { left: new Float32Array(length), right: new Float32Array(length) };
			const isDue = ({ clip }: Voice) => Math.round(clip.timing.start * sampleRate) < frame + length;
			for (const voice of waiting.filter(isDue)) {
				const { timing, sound } = voice.clip;
				if ((timing.end + tailSeconds(sound.peak)) * sampleRate + 1 < frame) continue;
				voice.stream = await open(voice.clip);
				if (!voice.stream) continue;
				playing.push(voice);
				await voice.stream.seek(Math.max(frame, voice.stream.position));
			}
			waiting = waiting.filter((voice) => !isDue(voice));
			for (const voice of playing) {
				await addVoice({ voice, mix, frame });
				if (performance.now() - lastBreath < YIELD_MS) continue;
				await breathe();
				lastBreath = performance.now();
			}
			playing = playing.filter(({ stream }) => stream !== null);
			yield mix;
		}
	} finally {
		for (const { stream } of playing) stream?.dispose();
	}
}

async function addVoice({
	voice,
	mix,
	frame,
}: {
	voice: Voice;
	mix: StereoBlock;
	frame: number;
}): Promise<void> {
	const { stream, matrix, gain } = voice;
	if (!stream) return;
	const offset = stream.position - frame;
	const length = mix.left.length - offset;
	if (length <= 0) return;
	const piece = await stream.next(length);
	if (piece) {
		const { left, right } = piece.block;
		const { leftToLeft, rightToLeft, leftToRight, rightToRight } = matrix;
		for (let i = 0; i < left.length; i++) {
			mix.left[offset + i] += gain * (leftToLeft * left[i] + rightToLeft * right[i]);
			mix.right[offset + i] += gain * (leftToRight * left[i] + rightToRight * right[i]);
		}
	}
	if (!piece || piece.block.left.length < length) {
		stream.dispose();
		voice.stream = null;
	}
}
