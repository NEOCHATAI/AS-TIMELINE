// A small GIF reader for the tests, written from the specification and not from
// the writer, so a mistake in one shows up in the other.

export interface ReadGif {
	width: number;
	height: number;
	loops: number | null;
	frames: Array<{ delay: number; area: [number, number, number, number]; pixels: Uint8Array }>;
}

export function decompress({ data, minCodeSize, count }: { data: Uint8Array; minCodeSize: number; count: number }): Uint8Array {
	const clear = 1 << minCodeSize;
	const end = clear + 1;
	const out: number[] = [];
	let table: number[][] = [];
	let size = minCodeSize + 1;
	let previous: number[] | null = null;
	let bit = 0;
	const reset = () => {
		table = Array.from({ length: clear }, (_, index) => [index]);
		table.push([], []);
		size = minCodeSize + 1;
		previous = null;
	};
	const read = () => {
		let code = 0;
		for (let index = 0; index < size; index++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << index;
		return code;
	};
	reset();
	while (bit + size <= data.length * 8) {
		const code = read();
		if (code === clear) {
			reset();
			continue;
		}
		if (code === end) {
			if (out.length !== count) throw new Error(`${out.length} pixels instead of ${count}`);
			return Uint8Array.from(out);
		}
		const last: number[] | null = previous;
		const entry: number[] | undefined = table[code] ?? (last && code === table.length ? [...last, last[0]] : undefined);
		if (!entry) throw new Error(`Unknown code ${code}`);
		out.push(...entry);
		if (last && table.length < 4096) table.push([...last, entry[0]]);
		if (table.length === 1 << size && size < 12) size++;
		previous = entry;
	}
	throw new Error("No end code");
}

export function readGif(bytes: Uint8Array): ReadGif {
	let at = 0;
	const byte = () => bytes[at++];
	const word = () => byte() | (byte() << 8);
	const text = (length: number) => String.fromCharCode(...bytes.subarray(at, (at += length)));
	const blocks = () => {
		const parts: number[] = [];
		for (let length = byte(); length > 0; length = byte()) {
			parts.push(...bytes.subarray(at, at + length));
			at += length;
		}
		return Uint8Array.from(parts);
	};
	if (text(6) !== "GIF89a") throw new Error("Not a GIF");
	const width = word();
	const height = word();
	const flags = byte();
	at += 2;
	if (flags & 0x80) throw new Error("Didn't expect colours for the whole file");
	const gif: ReadGif = { width, height, loops: null, frames: [] };
	let screen = new Uint8Array(width * height * 3);
	let control = { delay: 0, transparent: -1 };
	for (;;) {
		const kind = byte();
		if (kind === 0x3b) {
			if (at !== bytes.length) throw new Error("Bytes after the end");
			return gif;
		}
		if (kind === 0x21) {
			const label = byte();
			const data = blocks();
			if (label === 0xf9) control = { delay: data[1] | (data[2] << 8), transparent: data[0] & 1 ? data[3] : -1 };
			if (label === 0xff) gif.loops = data[12] | (data[13] << 8);
			continue;
		}
		if (kind !== 0x2c) throw new Error(`Unknown block ${kind}`);
		const area: [number, number, number, number] = [word(), word(), word(), word()];
		const colorCount = 2 << (byte() & 7);
		const colors = bytes.subarray(at, (at += colorCount * 3));
		const minCodeSize = byte();
		const [left, top, areaWidth, areaHeight] = area;
		const indices = decompress({ data: blocks(), minCodeSize, count: areaWidth * areaHeight });
		screen = screen.slice();
		indices.forEach((index, pixel) => {
			if (index === control.transparent) return;
			if (index >= colorCount) throw new Error("Colour outside the table");
			const target = (top + Math.floor(pixel / areaWidth)) * width + left + (pixel % areaWidth);
			screen.set(colors.subarray(index * 3, index * 3 + 3), target * 3);
		});
		gif.frames.push({ delay: control.delay, area, pixels: screen });
	}
}
