// The safety limiter at the end of the mix. It leaves everything below its
// ceiling untouched, so a mix that isn't too loud passes through unchanged.

import type { StereoBlock } from "@/audio-fx/dsp/sample-source";

/** Highest level the mix may reach. */
const CEILING = 0.98;
const RATIO = 20;
const ATTACK_SECONDS = 0.001;
const RELEASE_SECONDS = 0.12;
/** How far browsers delay sound inside a compressor node, to see peaks coming. */
export const MASTERING_LOOKAHEAD_SECONDS = 0.006;

/** A new compressor node holds sound back for its first tenth of a second. */
const SETTLE_SECONDS = 0.25;
const HANDOVER_SECONDS = 0.02;

const CEILING_DB = 20 * Math.log10(CEILING);
/** Browsers add make-up gain to a compressor by this rule; it is undone here. */
const MAKEUP_GAIN = 10 ** ((-CEILING_DB * (1 - 1 / RATIO) * 0.6) / 20);

export function createAudioMasteringChain({
	audioContext,
	destination,
}: {
	audioContext: BaseAudioContext;
	destination: AudioNode;
}): {
	input: AudioNode;
} {
	const limiter = audioContext.createDynamicsCompressor();
	limiter.threshold.value = CEILING_DB;
	limiter.knee.value = 0;
	limiter.ratio.value = RATIO;
	limiter.attack.value = ATTACK_SECONDS;
	limiter.release.value = RELEASE_SECONDS;

	// The clipper is straight up to the ceiling and flat above it, for the few
	// samples that get past the limiter's attack.
	const toClipper = audioContext.createGain();
	toClipper.gain.value = 1 / CEILING;
	const clipper = audioContext.createWaveShaper();
	clipper.curve = new Float32Array([-1, 0, 1]);
	const fromClipper = audioContext.createGain();
	fromClipper.gain.value = CEILING;

	toClipper.connect(clipper).connect(fromClipper).connect(destination);

	// Until the limiter has settled, sound goes around it, equally late.
	const input = audioContext.createGain();
	const settled = audioContext.currentTime + SETTLE_SECONDS;
	const limited = audioContext.createGain();
	limited.gain.setValueAtTime(0, audioContext.currentTime);
	limited.gain.setValueAtTime(0, settled);
	limited.gain.linearRampToValueAtTime(1 / MAKEUP_GAIN, settled + HANDOVER_SECONDS);
	const direct = audioContext.createGain();
	direct.gain.setValueAtTime(1, audioContext.currentTime);
	direct.gain.setValueAtTime(1, settled);
	direct.gain.linearRampToValueAtTime(0, settled + HANDOVER_SECONDS);
	const delay = audioContext.createDelay(1);
	delay.delayTime.value = lookaheadFrames(audioContext.sampleRate) / audioContext.sampleRate;
	input.connect(limiter).connect(limited).connect(toClipper);
	input.connect(delay).connect(direct).connect(toClipper);
	return { input };
}

function lookaheadFrames(sampleRate: number): number {
	return Math.floor(MASTERING_LOOKAHEAD_SECONDS * sampleRate);
}

export function isTooLoud({ left, right }: StereoBlock): boolean {
	return [left, right].some((samples) => {
		for (const sample of samples) if (sample > CEILING || sample < -CEILING) return true;
		return false;
	});
}

/** Limits a piece of the mix and returns the frames between `from` and `to`, still in step. */
export async function applyAudioMastering({
	block: { left, right },
	sampleRate,
	from,
	to,
}: {
	block: StereoBlock;
	sampleRate: number;
	from: number;
	to: number;
}): Promise<StereoBlock> {
	// Silence first, so the limiter is already at work when the sound begins.
	const lead = Math.ceil((SETTLE_SECONDS + HANDOVER_SECONDS) * sampleRate);
	const late = lead + lookaheadFrames(sampleRate);
	const context = new OfflineAudioContext(2, to + late, sampleRate);
	const buffer = new AudioBuffer({ numberOfChannels: 2, length: left.length, sampleRate });
	buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
	buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
	const source = context.createBufferSource();
	source.buffer = buffer;
	const { input } = createAudioMasteringChain({
		audioContext: context,
		destination: context.destination,
	});
	source.connect(input);
	source.start(lead / sampleRate);
	const limited = await context.startRendering();
	const cut = (channel: number) =>
		limited.getChannelData(channel).subarray(from + late, to + late);
	return { left: cut(0), right: cut(1) };
}
