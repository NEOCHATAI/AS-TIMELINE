import { forEachSpectrum } from "./spectrum";
import { round, toMono, type AudioSignal } from "./types";

const FRAMES_PER_SECOND = 50;
/** Next to the loudest speech, anything below this is a pause. */
const PAUSE_LEVEL = 0.03;

/**
 * How much each second sounds like someone talking, 0 to 1. Speech has its
 * energy between 100 Hz and 4 kHz, rises and falls about four times a second
 * with each syllable, and swaps between tones and hiss. It is an estimate from
 * those habits, not speech recognition.
 */
export function speechLikeness(signal: AudioSignal): number[] {
	const { sampleRate } = signal;
	const samples = toMono(signal);
	const hop = Math.round(sampleRate / FRAMES_PER_SECOND);
	const size = 2 ** Math.round(Math.log2(sampleRate * 0.032));
	const binHz = sampleRate / size;
	const frames = Math.max(1, Math.ceil(samples.length / hop));
	const voiceLevel = new Float32Array(frames);
	const voiceShare = new Float32Array(frames);
	const flatness = new Float32Array(frames);
	const lowBin = Math.ceil(100 / binHz);
	const voiceBin = Math.ceil(4000 / binHz);

	forEachSpectrum({
		samples,
		size,
		hop,
		visit: (magnitudes, frame) => {
			let voice = 0;
			let total = 1e-12;
			let logs = 0;
			for (let bin = 1; bin < magnitudes.length; bin++) {
				const power = magnitudes[bin] ** 2;
				total += power;
				if (bin < lowBin || bin >= voiceBin) continue;
				voice += power;
				logs += Math.log(power + 1e-14);
			}
			const count = voiceBin - lowBin;
			voiceLevel[frame] = Math.sqrt(voice);
			voiceShare[frame] = voice / total;
			flatness[frame] = Math.exp(logs / count) / (voice / count + 1e-14);
		},
	});

	const loud = Float32Array.from(voiceLevel).sort()[Math.floor((frames - 1) * 0.9)];
	const seconds = Math.max(1, Math.round(frames / FRAMES_PER_SECOND));
	return Array.from({ length: seconds }, (_, second) => {
		// Two seconds of context hold enough syllables to judge the rhythm.
		const from = Math.max(0, (second - 0.5) * FRAMES_PER_SECOND);
		const to = Math.min(frames, (second + 1.5) * FRAMES_PER_SECOND);
		const own = voiceLevel.subarray(second * FRAMES_PER_SECOND, (second + 1) * FRAMES_PER_SECOND);
		const present = own.filter((level) => level > loud * PAUSE_LEVEL).length / own.length;
		return round(
			scoreWindow({ voiceLevel, voiceShare, flatness, from, to }) * Math.min(1, present * 4),
		);
	});
}

function scoreWindow({
	voiceLevel,
	voiceShare,
	flatness,
	from,
	to,
}: {
	voiceLevel: Float32Array;
	voiceShare: Float32Array;
	flatness: Float32Array;
	from: number;
	to: number;
}): number {
	const count = to - from;
	if (count < FRAMES_PER_SECOND / 2) return 0;
	let mean = 0;
	let share = 0;
	let weight = 1e-9;
	let tonal = 0;
	for (let i = from; i < to; i++) {
		mean += voiceLevel[i] / count;
		share += voiceShare[i] * voiceLevel[i];
		tonal += (1 - Math.min(1, flatness[i] * 2.2)) * voiceLevel[i];
		weight += voiceLevel[i];
	}
	if (mean < 0.0008) return 0;

	// Strength of the level's rise and fall at syllable speed, against all other speeds.
	let syllables = 0;
	let everything = 1e-9;
	for (let hz = 1; hz <= 16; hz += 0.5) {
		let re = 0;
		let im = 0;
		for (let i = from; i < to; i++) {
			const phase = (2 * Math.PI * hz * (i - from)) / FRAMES_PER_SECOND;
			const taper = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / count);
			re += (voiceLevel[i] / mean - 1) * taper * Math.cos(phase);
			im += (voiceLevel[i] / mean - 1) * taper * Math.sin(phase);
		}
		const power = (4 * (re * re + im * im)) / count ** 2;
		everything += power;
		if (hz >= 2 && hz <= 8) syllables += power;
	}
	const rhythm = Math.min(1, syllables / 0.35) * Math.min(1, (syllables / everything) * 1.25);
	const inBand = Math.min(1, Math.max(0, (share / weight - 0.35) / 0.4));
	return Math.sqrt(rhythm * inBand) * Math.min(1, 0.35 + (tonal / weight) * 0.9);
}
