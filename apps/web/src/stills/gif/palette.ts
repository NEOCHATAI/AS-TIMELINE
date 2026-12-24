// Picks the colours of one picture. The method is median cut (Heckbert, "Color
// image quantization for frame buffer display", 1982), cutting the box with the
// most error at its mean (Wan, Wong and Prusinkiewicz, 1988), which keeps small
// but different colours better than cutting at the median.

const BITS = 6;
const SHIFT = 8 - BITS;
const CELLS = 1 << (3 * BITS);

const counts = new Uint32Array(CELLS);
const sums = [new Float64Array(CELLS), new Float64Array(CELLS), new Float64Array(CELLS)];

export interface Palette {
	/** Red, green, blue, red, green, blue… */
	colors: Uint8Array<ArrayBuffer>;
	/** How far apart neighbouring colours are, on average. 0 when every colour got its own place. */
	spacing: number;
}

interface Box {
	from: number;
	to: number;
	error: number;
	axis: number;
	mean: number;
}

const cellOf = (r: number, g: number, b: number) => ((r >> SHIFT) << (2 * BITS)) | ((g >> SHIFT) << BITS) | (b >> SHIFT);

/** At most `size` colours for the pixels where `isUsed` is set, or for all of them. */
export function buildPalette({ pixels, isUsed, size }: { pixels: Uint8ClampedArray; isUsed?: Uint8Array; size: number }): Palette {
	counts.fill(0);
	for (const sum of sums) sum.fill(0);
	const cells: number[] = [];
	for (let pixel = 0, at = 0; at < pixels.length; pixel++, at += 4) {
		if (isUsed && !isUsed[pixel]) continue;
		const cell = cellOf(pixels[at], pixels[at + 1], pixels[at + 2]);
		if (counts[cell]++ === 0) cells.push(cell);
		for (let channel = 0; channel < 3; channel++) sums[channel][cell] += pixels[at + channel];
	}
	if (cells.length === 0) return { colors: new Uint8Array(3), spacing: 0 };

	const order = Uint32Array.from(cells);
	const boxes = [measure({ order, from: 0, to: order.length })];
	while (boxes.length < size) {
		let widest = 0;
		for (let index = 1; index < boxes.length; index++) if (boxes[index].error > boxes[widest].error) widest = index;
		const box = boxes[widest];
		if (box.error <= 0) break;
		const middle = cut({ order, box });
		if (middle === box.from || middle === box.to) break;
		boxes[widest] = measure({ order, from: box.from, to: middle });
		boxes.push(measure({ order, from: middle, to: box.to }));
	}

	const colors = new Uint8Array(boxes.length * 3);
	let spread = 0;
	let total = 0;
	boxes.forEach(({ from, to, error }, index) => {
		const { count, means } = average({ order, from, to });
		for (let channel = 0; channel < 3; channel++) colors[index * 3 + channel] = Math.round(means[channel]);
		// A box of evenly spread colours is √12 times its deviation wide.
		spread += Math.sqrt((12 * error) / count) * count;
		total += count;
	});
	return { colors, spacing: spread / total };
}

function average({ order, from, to }: { order: Uint32Array; from: number; to: number }) {
	let count = 0;
	const means = [0, 0, 0];
	for (let index = from; index < to; index++) {
		const cell = order[index];
		count += counts[cell];
		for (let channel = 0; channel < 3; channel++) means[channel] += sums[channel][cell];
	}
	for (let channel = 0; channel < 3; channel++) means[channel] /= count;
	return { count, means };
}

function measure({ order, from, to }: { order: Uint32Array; from: number; to: number }): Box {
	const { means } = average({ order, from, to });
	const errors = [0, 0, 0];
	for (let index = from; index < to; index++) {
		const cell = order[index];
		for (let channel = 0; channel < 3; channel++) {
			const distance = sums[channel][cell] / counts[cell] - means[channel];
			errors[channel] += distance * distance * counts[cell];
		}
	}
	const error = Math.max(...errors);
	const axis = errors.indexOf(error);
	return { from, to, error: to - from > 1 ? error : 0, axis, mean: means[axis] };
}

/** Puts the darker cells of a box in front and returns where the others start. */
function cut({ order, box: { from, to, axis, mean } }: { order: Uint32Array; box: Box }): number {
	const sum = sums[axis];
	let middle = from;
	for (let index = from; index < to; index++) {
		const cell = order[index];
		if (sum[cell] / counts[cell] >= mean) continue;
		order[index] = order[middle];
		order[middle++] = cell;
	}
	return middle;
}

const nearest = new Int16Array(CELLS);

/** Bayer's 8 by 8 pattern (1973), from -0.5 to 0.5. It stays put, so still parts don't shimmer. */
const PATTERN = Float32Array.from({ length: 64 }, (_, index) => {
	const x = index & 7;
	const y = index >> 3;
	let value = 0;
	for (let bit = 0; bit < 3; bit++) {
		const right = (x >> bit) & 1;
		const down = (y >> bit) & 1;
		value = value * 4 + (((right ^ down) << 1) | down);
	}
	return (value + 0.5) / 64 - 0.5;
});

/** Measured: areas come closest to their true colour here, and more only adds grain. */
const PATTERN_STRENGTH = 0.7;

/** The number of the best colour for each pixel. Pixels that aren't used get `unused`. */
export function mapToPalette({
	pixels,
	width,
	palette: { colors, spacing },
	isUsed,
	unused = 0,
}: {
	pixels: Uint8ClampedArray;
	width: number;
	palette: Palette;
	isUsed?: Uint8Array;
	unused?: number;
}): Uint8Array {
	const indices = new Uint8Array(pixels.length / 4);
	const strength = spacing * PATTERN_STRENGTH;
	nearest.fill(-1);
	for (let pixel = 0, at = 0; at < pixels.length; pixel++, at += 4) {
		if (isUsed && !isUsed[pixel]) {
			indices[pixel] = unused;
			continue;
		}
		const x = pixel % width;
		const y = (pixel - x) / width;
		const shift = PATTERN[((y & 7) << 3) | (x & 7)] * strength;
		const r = clamp(pixels[at] + shift);
		const g = clamp(pixels[at + 1] + shift);
		const b = clamp(pixels[at + 2] + shift);
		const cell = cellOf(r, g, b);
		if (nearest[cell] < 0) nearest[cell] = findNearest({ colors, r, g, b });
		indices[pixel] = nearest[cell];
	}
	return indices;
}

const clamp = (value: number) => (value < 0 ? 0 : value > 255 ? 255 : value);

function findNearest({ colors, r, g, b }: { colors: Uint8Array; r: number; g: number; b: number }): number {
	let best = 0;
	let least = Number.POSITIVE_INFINITY;
	for (let at = 0; at < colors.length; at += 3) {
		const red = colors[at] - r;
		const green = colors[at + 1] - g;
		const blue = colors[at + 2] - b;
		// The eye sees green best and blue least.
		const distance = 3 * red * red + 6 * green * green + blue * blue;
		if (distance >= least) continue;
		least = distance;
		best = at / 3;
	}
	return best;
}
