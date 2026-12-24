import {
	audibleElement,
	buildMixPlan,
	orderedTracks,
} from "@/audio-fx/engine/plan";
import { renderPlan, renderPlanChunks } from "@/audio-fx/engine/render";
import type { SceneTracks } from "@/timeline";
import type { MediaAsset } from "@/media/types";

import { TICKS_PER_SECOND } from "@/wasm";
import {
	computeRmsBuckets,
	type SampleBucket,
} from "@/media/waveform-summary";

/** What video files use; most cameras and recorders do too. */
export const EXPORT_SAMPLE_RATE = 48_000;

export function createAudioContext({
	sampleRate,
}: {
	sampleRate?: number;
} = {}): AudioContext {
	const AudioContextConstructor =
		window.AudioContext ||
		(window as typeof window & { webkitAudioContext?: typeof AudioContext })
			.webkitAudioContext;

	return new AudioContextConstructor(sampleRate ? { sampleRate } : undefined);
}

export interface DecodedAudio {
	samples: Float32Array;
	sampleRate: number;
}

export async function decodeAudioToFloat32({
	audioBlob,
	sampleRate,
}: {
	audioBlob: Blob;
	sampleRate?: number;
}): Promise<DecodedAudio> {
	const audioContext = createAudioContext({ sampleRate });
	const arrayBuffer = await audioBlob.arrayBuffer();
	const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

	// mix down to mono
	const numChannels = audioBuffer.numberOfChannels;
	const length = audioBuffer.length;
	const samples = new Float32Array(length);

	for (let i = 0; i < length; i++) {
		let sum = 0;
		for (let channel = 0; channel < numChannels; channel++) {
			sum += audioBuffer.getChannelData(channel)[i];
		}
		samples[i] = sum / numChannels;
	}

	return { samples, sampleRate: audioBuffer.sampleRate };
}

/** Whether anything on the timeline can be heard. */
export function timelineHasAudio({
	tracks,
	mediaAssets,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
}): boolean {
	const media = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	return orderedTracks(tracks).some(
		(track) =>
			!("muted" in track && track.muted) &&
			track.elements.some((element) => audibleElement({ element, media }) !== null),
	);
}

/** The finished mix in one piece, from `start` to `end` (ticks). Null when nothing is audible. */
export async function createTimelineAudioBuffer({
	tracks,
	mediaAssets,
	duration,
	start = 0,
	end = duration,
	sampleRate = EXPORT_SAMPLE_RATE,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	duration: number;
	start?: number;
	end?: number;
	sampleRate?: number;
}): Promise<AudioBuffer | null> {
	const plan = buildMixPlan({ tracks, mediaAssets });
	if (plan.clips.length === 0) return null;
	return renderPlan({
		plan,
		start: start / TICKS_PER_SECOND,
		end: end / TICKS_PER_SECOND,
		sampleRate,
	});
}

/**
 * The same mix in pieces, for films too long to hold in memory. Joined, the
 * pieces equal the one-piece render. Yields nothing when nothing is audible.
 */
export async function* renderTimelineAudio({
	tracks,
	mediaAssets,
	start,
	end,
	sampleRate = EXPORT_SAMPLE_RATE,
	chunkSeconds,
}: {
	tracks: SceneTracks;
	mediaAssets: MediaAsset[];
	/** Ticks. */
	start: number;
	end: number;
	sampleRate?: number;
	chunkSeconds?: number;
}): AsyncGenerator<AudioBuffer, void, void> {
	const plan = buildMixPlan({ tracks, mediaAssets });
	if (plan.clips.length === 0) return;
	yield* renderPlanChunks({
		plan,
		start: start / TICKS_PER_SECOND,
		end: end / TICKS_PER_SECOND,
		sampleRate,
		chunkSeconds,
	});
}

function collectPeakRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): Float32Array {
	const channels = buffer.numberOfChannels;
	const peaks = new Float32Array(count);

	for (let c = 0; c < channels; c++) {
		const data = buffer.getChannelData(c);
		for (let i = 0; i < count; i++) {
			const { bucketStart: start, bucketEnd: end } = getSampleBucketRange({
				startSample,
				endSample,
				bucketIndex: i,
				bucketCount: count,
			});
			for (let j = start; j < end; j++) {
				const abs = Math.abs(data[j]);
				if (abs > peaks[i]) peaks[i] = abs;
			}
		}
	}

	return peaks;
}

export function extractPeakRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): number[] {
	return Array.from(
		collectPeakRange({
			buffer,
			count,
			startSample,
			endSample,
		}),
	);
}

export function getSampleBucketRange({
	startSample,
	endSample,
	bucketIndex,
	bucketCount,
}: {
	startSample: number;
	endSample: number;
	bucketIndex: number;
	bucketCount: number;
}): {
	bucketStart: number;
	bucketEnd: number;
} {
	const rangeLength = Math.max(0, endSample - startSample);
	const bucketStart =
		startSample + Math.floor((bucketIndex * rangeLength) / bucketCount);
	const bucketEnd =
		startSample + Math.floor(((bucketIndex + 1) * rangeLength) / bucketCount);
	return {
		bucketStart,
		bucketEnd: Math.max(bucketStart, bucketEnd),
	};
}

export function extractRmsBuckets({
	buffer,
	buckets,
}: {
	buffer: AudioBuffer;
	buckets: SampleBucket[];
}): number[] {
	return computeRmsBuckets({ buffer, buckets });
}

/**
 * Computes per-bucket waveform amplitude using the maximum RMS over a short
 * analysis window inside each bucket.
 *
 * A naive mean-RMS over a whole bucket averages silence together with nearby
 * sound, which smears transitions (e.g. the onset of speech) across the
 * bucket and makes the waveform respond late. Taking the max over fixed
 * short windows (~20 ms) preserves the smooth, non-jittery RMS character
 * while making transitions land where they actually happen in the audio.
 *
 * Channels are combined per-window before taking the max, so the measure
 * reflects total energy regardless of stereo layout.
 */
export function extractRmsRange({
	buffer,
	count,
	startSample,
	endSample,
}: {
	buffer: AudioBuffer;
	count: number;
	startSample: number;
	endSample: number;
}): number[] {
	return extractRmsBuckets({
		buffer,
		buckets: Array.from({ length: count }, (_, bucketIndex) =>
			getSampleBucketRange({
				startSample,
				endSample,
				bucketIndex,
				bucketCount: count,
			}),
		),
	});
}
