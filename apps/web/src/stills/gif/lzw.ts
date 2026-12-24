// The compression inside GIF files, written from the GIF89a specification
// (CompuServe, 1990), appendix F.

const MAX_CODES = 4096;
const MAX_CODE_SIZE = 12;
const BLOCK_BYTES = 255;
/** Prime, and well above the number of codes, so lookups stay short. */
const TABLE_SIZE = 9973;

const keys = new Int32Array(TABLE_SIZE);
const codes = new Int16Array(TABLE_SIZE);

/** Most bytes the result can take. */
function largestSize(pixels: number): number {
	const bytes = Math.ceil(((pixels + Math.ceil(pixels / MAX_CODES) + 3) * MAX_CODE_SIZE) / 8);
	return bytes + Math.ceil(bytes / BLOCK_BYTES) + 3;
}

/** Colour numbers in, a GIF data stream out: the code size, blocks of at most 255 bytes, and an empty block. */
export function compress({ indices, codeSize: minCodeSize }: { indices: Uint8Array; codeSize: number }): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(largestSize(indices.length));
	const clear = 1 << minCodeSize;
	const end = clear + 1;
	let position = 2;
	let blockStart = 1;
	let bits = 0;
	let bitCount = 0;
	let codeSize = minCodeSize + 1;
	let nextCode = end + 1;
	out[0] = minCodeSize;
	keys.fill(-1);

	const writeByte = (byte: number) => {
		if (position - blockStart > BLOCK_BYTES) {
			out[blockStart] = BLOCK_BYTES;
			blockStart = position++;
		}
		out[position++] = byte;
	};
	const writeCode = (code: number) => {
		bits |= code << bitCount;
		bitCount += codeSize;
		while (bitCount >= 8) {
			writeByte(bits & 255);
			bits >>>= 8;
			bitCount -= 8;
		}
	};

	writeCode(clear);
	let prefix = indices[0];
	for (let index = 1; index < indices.length; index++) {
		const next = indices[index];
		const key = (prefix << 8) | next;
		let slot = key % TABLE_SIZE;
		while (keys[slot] !== -1 && keys[slot] !== key) slot = slot + 1 === TABLE_SIZE ? 0 : slot + 1;
		if (keys[slot] === key) {
			prefix = codes[slot];
			continue;
		}
		writeCode(prefix);
		if (nextCode < MAX_CODES) {
			keys[slot] = key;
			codes[slot] = nextCode;
			// The reader learns each code one step later, so sizes grow when it can know.
			if (nextCode === 1 << codeSize) codeSize++;
			nextCode++;
		} else {
			writeCode(clear);
			keys.fill(-1);
			codeSize = minCodeSize + 1;
			nextCode = end + 1;
		}
		prefix = next;
	}
	if (indices.length > 0) writeCode(prefix);
	// The last code may have filled the current size for the reader too.
	if (nextCode === 1 << codeSize && codeSize < MAX_CODE_SIZE) codeSize++;
	writeCode(end);
	if (bitCount > 0) writeByte(bits & 255);
	out[blockStart] = position - blockStart - 1;
	out[position++] = 0;
	return out.slice(0, position);
}
