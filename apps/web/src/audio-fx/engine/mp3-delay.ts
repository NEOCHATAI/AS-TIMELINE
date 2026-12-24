const HEADER_BYTES = 4096;
/** Every MP3 decoder adds this many samples in front. */
const DECODER_DELAY = 529;

/**
 * Frames of silence an MP3 encoder put at the start, read from its LAME/Info
 * tag. Without this, an MP3 plays about 25 ms late.
 */
export function readMp3Delay(bytes: Uint8Array): number {
	const text = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
	for (let at = 0; at < Math.min(bytes.length - 160, 1024); at++) {
		const tag = text(at, 4);
		if (tag !== "Info" && tag !== "Xing") continue;
		const flags = bytes[at + 7];
		const encoderAt =
			at + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
		if (!/^[ -~]{4}/.test(text(encoderAt, 4))) return 0;
		const delay = (bytes[encoderAt + 21] << 4) | (bytes[encoderAt + 22] >> 4);
		return delay > 0 ? delay + DECODER_DELAY : 0;
	}
	return 0;
}

export async function mp3Delay(file: Blob): Promise<number> {
	const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
	const hasId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
	const start = hasId3
		? 10 + ((head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9])
		: 0;
	return readMp3Delay(new Uint8Array(await file.slice(start, start + HEADER_BYTES).arrayBuffer()));
}
