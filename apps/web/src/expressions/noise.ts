// Randomness that isn't: the same numbers in always give the same number out,
// so a frame looks the same in the preview, in the export and tomorrow.

/** Catmull-Rom curves can swing a quarter past their points; this keeps the noise within -1 and 1. */
const OVERSHOOT = 0.8;
const MAX_OCTAVES = 8;

function mix(value: number): number {
	let hash = value | 0;
	hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
	hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
	return hash ^ (hash >>> 16);
}

/** One whole number for a setting's name and a chosen seed. */
export function hashSeed({ text, seed }: { text: string; seed: number }): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
	}
	// Seeds such as 1 and 1.5 are different seeds.
	return mix(hash ^ mix(Math.round(seed * 1000)));
}

/** From 0 up to, not including, 1. */
export function randomAt({ seed, index }: { seed: number; index: number }): number {
	return (mix(seed + Math.imul(index | 0, 0x9e3779b1)) >>> 0) / 0x1_0000_0000;
}

/** A smooth line through random points, one per whole number of `x`. Stays within -1 and 1. */
export function smoothNoise({ seed, x }: { seed: number; x: number }): number {
	const cell = Math.floor(x);
	const t = x - cell;
	const point = (index: number) => randomAt({ seed, index }) * 2 - 1;
	const a = point(cell - 1);
	const b = point(cell);
	const c = point(cell + 1);
	const d = point(cell + 2);
	const curve = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
	return curve * OVERSHOOT;
}

/** Smooth noise with finer and finer noise on top. Stays within -1 and 1. */
export function layeredNoise({ seed, x, octaves }: { seed: number; x: number; octaves: number }): number {
	const count = Math.min(MAX_OCTAVES, Math.max(1, Math.round(octaves) || 1));
	let sum = 0;
	let total = 0;
	let strength = 1;
	for (let layer = 0; layer < count; layer++) {
		sum += strength * smoothNoise({ seed: seed + layer * 7919, x: x * 2 ** layer });
		total += strength;
		strength /= 2;
	}
	return sum / total;
}
