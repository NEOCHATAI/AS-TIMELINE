// Small made-up films, to know exactly where the subject is.

import type { ColorFrame } from "@/grading/samples";
import { TICKS_PER_SECOND } from "@/wasm";
import { type Attention, lookAt, type Seen } from "../attention";
import type { Sight } from "../plan";

export const WIDTH = 128;
export const HEIGHT = 72;

type Paint = (x: number, y: number) => readonly [number, number, number];

/** A fixed pattern, different on every pixel. */
const speckle = (x: number, y: number) => {
	const value = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
	return value - Math.floor(value);
};

/** Shelves and pictures on a wall: detail everywhere. `shift` moves the camera, in pixels. */
export const room =
	(shift = 0): Paint =>
	(x, y) => {
		const [column, row] = [Math.floor((x + shift) / 9), Math.floor(y / 11)];
		const tone = 90 + 70 * speckle(column, row);
		return [tone * 0.9, tone, tone * 1.05];
	};

export const plainWall: Paint = () => [150, 152, 155];
/** Beige, close to a light skin. */
export const warmWall: Paint = (x, y) => {
	const tone = 1 + 0.03 * (speckle(x, y) - 0.5);
	return [222 * tone, 184 * tone, 150 * tone];
};

const SKIN = { light: [226, 178, 152], medium: [178, 122, 92], dark: [92, 58, 44] } as const;

/** Head and shoulders, `x` the middle of the face in fractions of the width. */
export function person({ x: middle, behind, skin = "medium", size = 1 }: { x: number; behind: Paint; skin?: keyof typeof SKIN; size?: number }): Paint {
	return (x, y) => {
		const [dx, dy] = [(x - middle * WIDTH) / size, (y - 26) / size];
		const isEye = Math.abs(Math.abs(dx) - 4) < 1.2 && Math.abs(dy + 2) < 1.2;
		if ((dx / 9) ** 2 + (dy / 12) ** 2 < 1) return isEye || (Math.abs(dx) < 3 && Math.abs(dy - 6) < 1) ? [40, 25, 25] : SKIN[skin];
		if (dy > 12 && Math.abs(dx) < 10 + (dy - 12) * 0.4) return [48, 62, 96];
		return behind(x, y);
	};
}

/** A box that isn't a person: a car, a ball. */
export function thing({ x: middle, behind, color = [70, 80, 90] }: { x: number; behind: Paint; color?: readonly [number, number, number] }): Paint {
	return (x, y) => (Math.abs(x - middle * WIDTH) < 9 && y > 34 && y < 52 ? Math.floor(x - middle * WIDTH + y + 60) % 6 < 3 ? color : [color[0] + 60, color[1] + 60, color[2] + 60] : behind(x, y));
}

export function frameOf(paint: Paint): ColorFrame {
	const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
	for (let y = 0, at = 0; y < HEIGHT; y++) {
		for (let x = 0; x < WIDTH; x++, at += 4) rgba.set([...paint(x, y), 255], at);
	}
	return { width: WIDTH, height: HEIGHT, rgba };
}

/** What a clip that shows this film is seen as, five looks a second. Times in seconds of the clip. */
export function filmed({ seconds, paint, cuts = [], from = 0 }: { seconds: number; paint: (time: number) => Paint; cuts?: number[]; from?: number }): Sight {
	const looks: Sight["looks"] = [];
	let previous: Seen | null = null;
	for (let step = 0; step <= seconds * 5; step++) {
		const time = Math.min(seconds, step / 5);
		const { attention, seen }: { attention: Attention; seen: Seen } = lookAt({ frame: frameOf(paint(time)), previous });
		previous = seen;
		looks.push({ time: Math.round(time * TICKS_PER_SECOND), fileSeconds: from + time, attention });
	}
	return { looks, cuts: cuts.map((at) => Math.round(at * TICKS_PER_SECOND)) };
}
