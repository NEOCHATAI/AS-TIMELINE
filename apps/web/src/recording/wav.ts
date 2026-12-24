const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

export function toInt16({ samples }: { samples: Float32Array }): Int16Array<ArrayBuffer> {
	const result = new Int16Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		result[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32_767);
	}
	return result;
}

export function wavHeader({ frames, sampleRate }: { frames: number; sampleRate: number }): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(HEADER_BYTES);
	const view = new DataView(bytes.buffer);
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
	};
	const dataBytes = frames * BYTES_PER_SAMPLE;
	text(0, "RIFF");
	view.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
	text(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
	view.setUint16(32, BYTES_PER_SAMPLE, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, dataBytes, true);
	return bytes;
}

/**
 * A mono 16-bit WAV of part of a recording. The sound stays in blobs, which the
 * browser may keep on disk, so an hour of talking is never copied in memory.
 */
export function buildWav({
	sound,
	sampleRate,
	skipFrames,
	frames,
}: {
	/** Raw 16-bit samples. */
	sound: Blob;
	sampleRate: number;
	skipFrames: number;
	frames: number;
}): Blob {
	const start = skipFrames * BYTES_PER_SAMPLE;
	return new Blob([wavHeader({ frames, sampleRate }), sound.slice(start, start + frames * BYTES_PER_SAMPLE)], { type: "audio/wav" });
}
