import type { AudioSignal } from "./types";

const HEADER_BYTES = 44;

/** 16-bit PCM WAV file. */
export function encodeWav({ channels, sampleRate }: AudioSignal): Uint8Array<ArrayBuffer> {
	const frames = channels[0].length;
	const blockAlign = channels.length * 2;
	const bytes = new Uint8Array(HEADER_BYTES + frames * blockAlign);
	const view = new DataView(bytes.buffer);
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
	};
	text(0, "RIFF");
	view.setUint32(4, bytes.length - 8, true);
	text(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels.length, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * blockAlign, true);
	view.setUint16(32, blockAlign, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, frames * blockAlign, true);

	const samples = new Int16Array(bytes.buffer, HEADER_BYTES);
	channels.forEach((channel, index) => {
		for (let i = 0; i < frames; i++) {
			const value = Math.max(-1, Math.min(1, channel[i]));
			samples[i * channels.length + index] = Math.round(value * 32_767);
		}
	});
	return bytes;
}
