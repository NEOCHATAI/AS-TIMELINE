// Tracks into master, built from Web Audio nodes. The live player and the
// offline renderer both mix through this.

import { panMatrix } from "../dsp/levels";
import { faderGain } from "../track-audio";
import type { TrackPlan } from "./plan";

/** Long enough to hide a jump, short enough to feel immediate. */
const GLIDE_SECONDS = 0.012;

interface Strip {
	input: GainNode;
	output: GainNode;
	matrix: Record<"leftToLeft" | "rightToLeft" | "leftToRight" | "rightToRight", GainNode>;
}

export interface MixGraph {
	/** Where a track's clips connect. */
	trackInput: (trackId: string) => AudioNode;
	/** The track after its fader and pan, for a meter. */
	trackOutput: (trackId: string) => AudioNode;
	/** The mix after the master fader. */
	master: AudioNode;
	update: (settings: { tracks: readonly TrackPlan[]; masterVolumeDb: number }) => void;
}

export function createMixGraph({
	context,
	destination,
}: {
	context: BaseAudioContext;
	destination: AudioNode;
}): MixGraph {
	const master = context.createGain();
	master.connect(destination);
	const strips = new Map<string, Strip>();
	let settings = new Map<string, TrackPlan>();

	const setGain = (param: AudioParam, value: number, isNew = false) => {
		if (isNew || context.currentTime === 0) param.value = value;
		else param.setTargetAtTime(value, context.currentTime, GLIDE_SECONDS);
	};
	const apply = (strip: Strip, { volumeDb, pan }: Omit<TrackPlan, "id">, isNew = false) => {
		setGain(strip.output.gain, faderGain(volumeDb), isNew);
		const matrix = panMatrix(pan);
		for (const key of Object.keys(strip.matrix) as Array<keyof Strip["matrix"]>) {
			setGain(strip.matrix[key].gain, matrix[key], isNew);
		}
	};
	const stripFor = (trackId: string): Strip => {
		const existing = strips.get(trackId);
		if (existing) return existing;
		const input = context.createGain();
		input.channelCount = 2;
		input.channelCountMode = "explicit";
		const split = context.createChannelSplitter(2);
		const merge = context.createChannelMerger(2);
		const output = context.createGain();
		const route = (from: 0 | 1, to: 0 | 1) => {
			const gain = context.createGain();
			split.connect(gain, from);
			gain.connect(merge, 0, to);
			return gain;
		};
		const strip: Strip = {
			input,
			output,
			matrix: {
				leftToLeft: route(0, 0),
				rightToLeft: route(1, 0),
				leftToRight: route(0, 1),
				rightToRight: route(1, 1),
			},
		};
		input.connect(split);
		merge.connect(output).connect(master);
		strips.set(trackId, strip);
		apply(strip, settings.get(trackId) ?? { volumeDb: 0, pan: 0 }, true);
		return strip;
	};

	return {
		master,
		trackInput: (trackId) => stripFor(trackId).input,
		trackOutput: (trackId) => stripFor(trackId).output,
		update: ({ tracks, masterVolumeDb }) => {
			settings = new Map(tracks.map((track) => [track.id, track]));
			setGain(master.gain, faderGain(masterVolumeDb));
			for (const [trackId, strip] of strips) {
				const track = settings.get(trackId);
				if (track) {
					apply(strip, track);
					continue;
				}
				strips.delete(trackId);
				setGain(strip.output.gain, 0);
				setTimeout(() => strip.output.disconnect(), GLIDE_SECONDS * 8000);
			}
		},
	};
}
