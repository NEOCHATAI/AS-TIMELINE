// Packs a stabilisation into a short string that can live in the project file, and reads it back.

/** Plain JSON. Read it with `correctionAt`. */
export interface Stabilization {
	version: 1;
	/** Source time of the first frame, in seconds. */
	start: number;
	/** Seconds from one frame to the next (the average, if they vary). */
	step: number;
	/** The constant enlargement that hides the edges; already part of every correction's scale. */
	zoom: number;
	/** The shake was too big for the allowed zoom, so some of it was left in. */
	isLimited: boolean;
	data: string;
}

/** How to draw one source frame: see `correctionAt`. */
export interface Correction {
	dx: number;
	dy: number;
	rotation: number;
	scale: number;
}

/** One corrected frame. */
export interface TimedCorrection extends Correction {
	time: number;
}

// The size of one step of each stored number. All stay under a twentieth of a pixel in a 1080p picture.
const SHIFT_UNIT = 2e-5;
const DEGREE_UNIT = 0.002;
const SCALE_UNIT = 2e-5;
const SECOND_UNIT = 1e-4;
const COLUMNS = 5;

/**
 * Each number is stored as the change since the frame before, small changes in fewer bytes. Times are
 * stored as how far each frame is off an even beat, which is nothing at all for most files.
 */
export function packCorrections({
	corrections,
	zoom,
	isLimited,
}: {
	corrections: TimedCorrection[];
	zoom: number;
	isLimited: boolean;
}): Stabilization {
	const count = corrections.length;
	const start = count > 0 ? corrections[0].time : 0;
	const step = count > 1 ? (corrections[count - 1].time - start) / (count - 1) : 0;
	const beat = corrections.map(({ time }, index) => Math.round((time - start - index * step) / SECOND_UNIT));
	const isEven = beat.every((offset) => Math.abs(offset) <= 2);

	const bytes: number[] = [isEven ? 0 : 1];
	const last = new Array<number>(COLUMNS).fill(0);
	corrections.forEach(({ dx, dy, rotation, scale }, index) => {
		const values = [
			Math.round(dx / SHIFT_UNIT),
			Math.round(dy / SHIFT_UNIT),
			Math.round(rotation / DEGREE_UNIT),
			Math.round((scale - zoom) / SCALE_UNIT),
			beat[index],
		];
		for (let column = 0; column < (isEven ? COLUMNS - 1 : COLUMNS); column++) {
			writeNumber(bytes, values[column] - last[column]);
			last[column] = values[column];
		}
	});
	return { version: 1, start, step, zoom, isLimited, data: toBase64(bytes) };
}

export function unpackCorrections({ start, step, zoom, data }: Stabilization): TimedCorrection[] {
	const bytes = fromBase64(data);
	const columns = bytes[0] === 0 ? COLUMNS - 1 : COLUMNS;
	const last = new Array<number>(COLUMNS).fill(0);
	const corrections: TimedCorrection[] = [];
	const reader = { bytes, at: 1 };
	while (reader.at < bytes.length) {
		for (let column = 0; column < columns; column++) last[column] += readNumber(reader);
		corrections.push({
			time: start + corrections.length * step + last[4] * SECOND_UNIT,
			dx: last[0] * SHIFT_UNIT,
			dy: last[1] * SHIFT_UNIT,
			rotation: last[2] * DEGREE_UNIT,
			scale: zoom + last[3] * SCALE_UNIT,
		});
	}
	return corrections;
}

/** Seven bits per byte, lowest first; the sign goes in the lowest bit so small numbers stay short. */
function writeNumber(bytes: number[], value: number): void {
	let rest = value < 0 ? -value * 2 - 1 : value * 2;
	while (rest >= 128) {
		bytes.push((rest % 128) + 128);
		rest = Math.floor(rest / 128);
	}
	bytes.push(rest);
}

function readNumber(reader: { bytes: Uint8Array; at: number }): number {
	let value = 0;
	let place = 1;
	while (reader.at < reader.bytes.length) {
		const byte = reader.bytes[reader.at++];
		value += (byte % 128) * place;
		place *= 128;
		if (byte < 128) break;
	}
	return value % 2 === 1 ? -(value + 1) / 2 : value / 2;
}

function toBase64(bytes: number[]): string {
	let text = "";
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text);
}

function fromBase64(data: string): Uint8Array {
	return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
}
