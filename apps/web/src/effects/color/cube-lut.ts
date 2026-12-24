// Colour lookup tables (.cube files) for the Look effect.
//
// An imported table is shrunk to at most 33 steps a side and kept inside the
// effect's own settings as text, so a project carries its LUTs with it.

export const MAX_LUT_SIZE = 33;
const PREFIX = "cube1";

export interface ParsedLut {
	name: string;
	size: number;
	/** size^3 x RGB, 0..1, red changing fastest. */
	rgb: Float32Array;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function parseCube(text: string, fallbackName = "LUT"): ParsedLut {
	let name = fallbackName;
	let size3d = 0;
	let size1d = 0;
	let domainMin = [0, 0, 0];
	let domainMax = [1, 1, 1];
	const values: number[] = [];

	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.replace(/#.*/, "").trim();
		if (!line) continue;
		const first = line.split(/\s+/)[0].toUpperCase();
		if (first === "TITLE") {
			name = line.replace(/^TITLE\s+/i, "").replace(/^"|"$/g, "").trim() || name;
		} else if (first === "LUT_3D_SIZE") {
			size3d = Number.parseInt(line.split(/\s+/)[1], 10);
		} else if (first === "LUT_1D_SIZE") {
			size1d = Number.parseInt(line.split(/\s+/)[1], 10);
		} else if (first === "DOMAIN_MIN") {
			domainMin = line.split(/\s+/).slice(1, 4).map(Number);
		} else if (first === "DOMAIN_MAX") {
			domainMax = line.split(/\s+/).slice(1, 4).map(Number);
		} else if (/^[-+\d.]/.test(line)) {
			const parts = line.split(/\s+/).map(Number);
			if (parts.length >= 3 && parts.every(Number.isFinite)) values.push(parts[0], parts[1], parts[2]);
		}
	}

	if (domainMin.length !== 3 || domainMax.length !== 3 || [...domainMin, ...domainMax].some((v) => !Number.isFinite(v))) {
		throw new Error("This LUT has an unreadable DOMAIN line.");
	}
	const span = domainMax.map((max, i) => max - domainMin[i]);
	if (span.some((v) => v <= 0)) throw new Error("This LUT has an empty DOMAIN.");
	// Output is expected in 0..1 whatever the input range was.
	const entries = values.length / 3;

	if (size3d > 1) {
		if (size3d > 256) throw new Error("This LUT is too big (over 256 steps).");
		if (entries !== size3d ** 3) {
			throw new Error(`This LUT should have ${size3d ** 3} colours but has ${entries}.`);
		}
		const identityDomain = domainMin.every((v) => v === 0) && span.every((v) => v === 1);
		const raw = { name, size: size3d, rgb: new Float32Array(values.map(clamp01)) };
		if (identityDomain && size3d <= MAX_LUT_SIZE) return raw;
		return resample(raw, Math.min(size3d, MAX_LUT_SIZE), domainMin, span);
	}

	if (size1d > 1) {
		if (entries !== size1d) throw new Error(`This LUT should have ${size1d} colours but has ${entries}.`);
		// A 1D table becomes a cube: each channel looks itself up.
		const size = MAX_LUT_SIZE;
		const rgb = new Float32Array(size ** 3 * 3);
		const read = (channel: number, x: number) => {
			const at = clamp01(x) * (size1d - 1);
			const i = Math.floor(at);
			const j = Math.min(size1d - 1, i + 1);
			const t = at - i;
			return clamp01(values[i * 3 + channel] * (1 - t) + values[j * 3 + channel] * t);
		};
		for (let b = 0; b < size; b++) {
			for (let g = 0; g < size; g++) {
				for (let r = 0; r < size; r++) {
					const index = ((b * size + g) * size + r) * 3;
					const input = [r, g, b].map((v, channel) => (v / (size - 1)) * span[channel] + domainMin[channel]);
					rgb[index] = read(0, input[0]);
					rgb[index + 1] = read(1, input[1]);
					rgb[index + 2] = read(2, input[2]);
				}
			}
		}
		return { name, size, rgb };
	}

	throw new Error("This doesn't look like a .cube LUT (no LUT_3D_SIZE or LUT_1D_SIZE).");
}

/**
 * Trilinear resample to `size` steps. The new cube covers 0..1; the old one
 * covered domainMin .. domainMin + span.
 */
function resample(
	lut: ParsedLut,
	size: number,
	domainMin: number[],
	span: number[],
	position: (value: number) => number = (value) => value,
): ParsedLut {
	const rgb = new Float32Array(size ** 3 * 3);
	const n = lut.size;
	const at = (i: number, j: number, k: number, channel: number) => lut.rgb[((k * n + j) * n + i) * 3 + channel];
	const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
	const sample = (u: number[], channel: number) => {
		const f = u.map((v) => clamp01(v) * (n - 1));
		const [x0, y0, z0] = f.map(Math.floor);
		const [x1, y1, z1] = [x0, y0, z0].map((v) => Math.min(n - 1, v + 1));
		const [tx, ty, tz] = [f[0] - x0, f[1] - y0, f[2] - z0];
		return lerp(
			lerp(lerp(at(x0, y0, z0, channel), at(x1, y0, z0, channel), tx), lerp(at(x0, y1, z0, channel), at(x1, y1, z0, channel), tx), ty),
			lerp(lerp(at(x0, y0, z1, channel), at(x1, y0, z1, channel), tx), lerp(at(x0, y1, z1, channel), at(x1, y1, z1, channel), tx), ty),
			tz,
		);
	};
	for (let b = 0; b < size; b++) {
		for (let g = 0; g < size; g++) {
			for (let r = 0; r < size; r++) {
				const index = ((b * size + g) * size + r) * 3;
				const u = [r, g, b].map((v, channel) => position((v / (size - 1) - domainMin[channel]) / span[channel]));
				for (let channel = 0; channel < 3; channel++) rgb[index + channel] = sample(u, channel);
			}
		}
	}
	return { name: lut.name, size, rgb };
}

/**
 * Shrinks a cube to the size kept in projects. `position` says where an input
 * sits in the cube when its steps aren't evenly spaced.
 */
export function fitLut(lut: ParsedLut, position?: (value: number) => number): ParsedLut {
	if (lut.size <= MAX_LUT_SIZE && !position) return lut;
	// An uneven cube is made even at the finest size, so close steps aren't lost.
	const size = position ? MAX_LUT_SIZE : Math.min(lut.size, MAX_LUT_SIZE);
	return resample(lut, size, [0, 0, 0], [1, 1, 1], position);
}

const toBase64 = (bytes: Uint8Array) => {
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));

/** The text form kept in the project: `cube1:<size>:<name>:<base64>`. */
export function encodeLut(lut: ParsedLut): string {
	const bytes = new Uint8Array(lut.rgb.length);
	for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(clamp01(lut.rgb[i]) * 255);
	const name = lut.name.replace(/[:\r\n]/g, " ").trim().slice(0, 60) || "LUT";
	return `${PREFIX}:${lut.size}:${name}:${toBase64(bytes)}`;
}

export function decodeLut(text: string): ParsedLut | null {
	const match = /^cube1:(\d+):([^:]*):([A-Za-z0-9+/=]+)$/.exec(text);
	if (!match) return null;
	const size = Number(match[1]);
	if (size < 2 || size > MAX_LUT_SIZE) return null;
	let bytes: Uint8Array;
	try {
		bytes = fromBase64(match[3]);
	} catch {
		return null;
	}
	if (bytes.length !== size ** 3 * 3) return null;
	const rgb = new Float32Array(bytes.length);
	for (let i = 0; i < bytes.length; i++) rgb[i] = bytes[i] / 255;
	return { name: match[2], size, rgb };
}

/** RGBA floats for the GPU. */
export function lutToRgba(lut: ParsedLut): Float32Array {
	const count = lut.size ** 3;
	const data = new Float32Array(count * 4);
	for (let i = 0; i < count; i++) {
		data[i * 4] = lut.rgb[i * 3];
		data[i * 4 + 1] = lut.rgb[i * 3 + 1];
		data[i * 4 + 2] = lut.rgb[i * 3 + 2];
		data[i * 4 + 3] = 1;
	}
	return data;
}

export function lutName(text: string): string | null {
	return /^cube1:\d+:([^:]*):/.exec(text)?.[1] ?? null;
}

/** A cube that returns its input, handy for tests. */
export function identityLut(size = 17): ParsedLut {
	const rgb = new Float32Array(size ** 3 * 3);
	for (let b = 0; b < size; b++) {
		for (let g = 0; g < size; g++) {
			for (let r = 0; r < size; r++) {
				const index = ((b * size + g) * size + r) * 3;
				rgb[index] = r / (size - 1);
				rgb[index + 1] = g / (size - 1);
				rgb[index + 2] = b / (size - 1);
			}
		}
	}
	return { name: "Identity", size, rgb };
}
