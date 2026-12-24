// Reads and writes wave files with 16-bit sound, the kind the voices give.

export interface Sound {
	sampleRate: number;
	/** One channel. */
	samples: Int16Array<ArrayBuffer>;
}

const PLAIN = 1;
const EXTENSIBLE = 0xfffe;

const nameAt = ({ view, at }: { view: DataView; at: number }) => String.fromCharCode(...[0, 1, 2, 3].map((step) => view.getUint8(at + step)));

export function readWave(bytes: Uint8Array): Sound {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const broken = () => new Error("The voice gave a sound that can't be used. Try another voice.");
	if (bytes.byteLength < 12 || nameAt({ view, at: 0 }) !== "RIFF" || nameAt({ view, at: 8 }) !== "WAVE") throw broken();
	let format: { channels: number; sampleRate: number } | null = null;
	for (let at = 12; at + 8 <= bytes.byteLength; ) {
		const name = nameAt({ view, at });
		const from = at + 8;
		// A voice that writes while it speaks doesn't always fill in the length.
		const size = Math.min(view.getUint32(at + 4, true), bytes.byteLength - from);
		if (name === "fmt " && size >= 16) {
			const kind = view.getUint16(from, true);
			const channels = view.getUint16(from + 2, true);
			if ((kind !== PLAIN && kind !== EXTENSIBLE) || view.getUint16(from + 14, true) !== 16 || channels === 0) throw broken();
			format = { channels, sampleRate: view.getUint32(from + 4, true) };
		}
		if (name === "data") {
			if (!format || format.sampleRate === 0) throw broken();
			const { channels, sampleRate } = format;
			const samples = new Int16Array(Math.floor(size / 2 / channels));
			for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(from + index * 2 * channels, true);
			return { sampleRate, samples };
		}
		at = from + size + (size % 2);
	}
	throw broken();
}

export function writeWave({ sampleRate, samples }: Sound): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(44 + samples.length * 2);
	const view = new DataView(bytes.buffer);
	const name = (at: number, text: string) => {
		for (let index = 0; index < 4; index++) view.setUint8(at + index, text.charCodeAt(index));
	};
	name(0, "RIFF");
	view.setUint32(4, bytes.length - 8, true);
	name(8, "WAVE");
	name(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, PLAIN, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	name(36, "data");
	view.setUint32(40, samples.length * 2, true);
	for (let index = 0; index < samples.length; index++) view.setInt16(44 + index * 2, samples[index], true);
	return bytes;
}

/** About -50 dB: quieter than any part of a word. */
const QUIET = 100;
const KEPT_BEFORE_SECONDS = 0.02;
const KEPT_AFTER_SECONDS = 0.08;

/** Takes off the silence a voice starts and ends with. Null when nothing is said at all. */
export function trimSilence({ sampleRate, samples }: Sound): Sound | null {
	const isLoud = (sample: number) => Math.abs(sample) > QUIET;
	const first = samples.findIndex(isLoud);
	if (first < 0) return null;
	const last = samples.findLastIndex(isLoud);
	const from = Math.max(0, first - Math.round(KEPT_BEFORE_SECONDS * sampleRate));
	const to = Math.min(samples.length, last + 1 + Math.round(KEPT_AFTER_SECONDS * sampleRate));
	return { sampleRate, samples: samples.slice(from, to) };
}

export const secondsOf = ({ samples, sampleRate }: Sound) => samples.length / sampleRate;

/** Between two sounds in one file, so a clip that is pulled a little longer stays quiet. */
const GAP_SECONDS = 0.5;

/** Puts sounds one after the other. Says where each one starts, in seconds. */
export function joinSounds(sounds: readonly Sound[]): { sound: Sound; starts: number[] } {
	const [{ sampleRate }] = sounds;
	if (sounds.some((sound) => sound.sampleRate !== sampleRate)) throw new Error("The voice gave sounds that don't fit together. Try another voice.");
	const gap = Math.round(GAP_SECONDS * sampleRate);
	const samples = new Int16Array(sounds.reduce((sum, sound) => sum + sound.samples.length + gap, -gap));
	const starts: number[] = [];
	let at = 0;
	for (const sound of sounds) {
		starts.push(at / sampleRate);
		samples.set(sound.samples, at);
		at += sound.samples.length + gap;
	}
	return { sound: { sampleRate, samples }, starts };
}
