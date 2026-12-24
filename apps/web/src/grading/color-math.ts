// Colour spaces as plain numbers. Colours are red, green, blue from 0 to 1 the
// way they are stored in a picture, unless a name says "linear".

export type Rgb = [number, number, number];

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const smoothstep = (low: number, high: number, value: number): number => {
	const t = clamp((value - low) / (high - low), 0, 1);
	return t * t * (3 - 2 * t);
};

export const toLinear = (value: number): number => (value <= 0.04045 ? Math.max(value, 0) / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

export const fromLinear = (value: number): number => (value <= 0.0031308 ? Math.max(value, 0) * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

export const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Oklab (Björn Ottosson, 2020): equal steps look equally large, and hue stays put when a colour fades. */
export function oklab([r, g, b]: Readonly<Rgb>): Rgb {
	const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

export function fromOklab([L, a, b]: Readonly<Rgb>): Rgb {
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
	];
}

/** Degrees, 0 to 360, of the a and b of Oklab. */
export const hueOf = (a: number, b: number): number => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

/** CIELAB for daylight (D65). */
export function cielab([r, g, b]: Readonly<Rgb>): Rgb {
	const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
	const f = (value: number) => (value > 216 / 24389 ? Math.cbrt(value) : ((24389 / 27) * value + 16) / 116);
	const x = f((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047);
	const y = f(0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb);
	const z = f((0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 between two pictures' colours: about 1 is the least people can see. */
export function deltaE(first: Readonly<Rgb>, second: Readonly<Rgb>): number {
	return deltaE2000(cielab(first), cielab(second));
}

/** The formula as in Sharma, Wu and Dalal (2005), on CIELAB values. */
export function deltaE2000([l1, a1, b1]: Readonly<Rgb>, [l2, a2, b2]: Readonly<Rgb>): number {
	const rad = Math.PI / 180;
	const mean = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
	const g = 0.5 * (1 - Math.sqrt(mean ** 7 / (mean ** 7 + 25 ** 7)));
	const [p1, p2] = [a1 * (1 + g), a2 * (1 + g)];
	const [c1, c2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
	const [h1, h2] = [c1 === 0 ? 0 : hueOf(p1, b1), c2 === 0 ? 0 : hueOf(p2, b2)];
	const isGrey = c1 * c2 === 0;
	let turn = isGrey ? 0 : h2 - h1;
	if (turn > 180) turn -= 360;
	else if (turn < -180) turn += 360;
	const dL = l2 - l1;
	const dC = c2 - c1;
	const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((turn * rad) / 2);
	const meanL = (l1 + l2) / 2;
	const meanC = (c1 + c2) / 2;
	let meanH = h1 + h2;
	if (!isGrey) {
		if (Math.abs(h1 - h2) <= 180) meanH /= 2;
		else meanH = (meanH + (meanH < 360 ? 360 : -360)) / 2;
	}
	const t =
		1 -
		0.17 * Math.cos((meanH - 30) * rad) +
		0.24 * Math.cos(2 * meanH * rad) +
		0.32 * Math.cos((3 * meanH + 6) * rad) -
		0.2 * Math.cos((4 * meanH - 63) * rad);
	const sL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2);
	const sC = 1 + 0.045 * meanC;
	const sH = 1 + 0.015 * meanC * t;
	const twist = -2 * Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)) * Math.sin(60 * rad * Math.exp(-(((meanH - 275) / 25) ** 2)));
	return Math.sqrt((dL / sL) ** 2 + (dC / sC) ** 2 + (dH / sH) ** 2 + twist * (dC / sC) * (dH / sH));
}
