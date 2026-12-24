import { describe, expect, test } from "bun:test";
import { type Attention, cellsInBox, focusOn, lookAt, type Seen } from "../attention";
import { frameOf, person, plainWall, room, thing, warmWall, WIDTH } from "./film";

/** Share of the attention within an upright window as wide as 9:16 has in 16:9, around `x`. */
function shareAround({ columns, weights }: Attention, x: number, width = 0.316): number {
	return weights.reduce((sum, weight, cell) => sum + (Math.abs(((cell % columns) + 0.5) / columns - x) < width / 2 ? weight : 0), 0);
}

function bestPlace(attention: Attention): number {
	const places = Array.from({ length: 65 }, (_, index) => 0.158 + (index / 64) * 0.684);
	const shares = places.map((x) => shareAround(attention, x) - 0.02 * shareAround(attention, x, 0.2));
	return places[shares.indexOf(Math.max(...shares))];
}

const look = (paint: Parameters<typeof frameOf>[0], before?: Parameters<typeof frameOf>[0]) => {
	const previous: Seen | null = before ? lookAt({ frame: frameOf(before), previous: null }).seen : null;
	return lookAt({ frame: frameOf(paint), previous }).attention;
};

describe("what draws the eye", () => {
	test("adds up to one, for any picture", () => {
		for (const paint of [plainWall, warmWall, room(), () => [0, 0, 0] as const]) {
			const { weights } = look(paint);
			expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 4);
			expect(weights.every((weight) => weight >= 0)).toBe(true);
		}
	});

	for (const [name, behind] of [["a plain wall", plainWall], ["a busy room", room()], ["a wall the colour of skin", warmWall]] as const) {
		for (const skin of ["light", "medium", "dark"] as const) {
			test(`a person with ${skin} skin in front of ${name}`, () => {
				for (const x of [0.2, 0.5, 0.8]) {
					const attention = look(person({ x, behind, skin }));
					expect(Math.abs(bestPlace(attention) - x)).toBeLessThan(0.12);
					expect(shareAround(attention, x)).toBeGreaterThan(0.5);
				}
			});
		}
	}

	test("something that moves, more than something that doesn't", () => {
		const scene = (x: number) => thing({ x, behind: thing({ x: 0.2, behind: room() }) });
		const attention = look(scene(0.8), scene(0.77));
		expect(shareAround(attention, 0.8)).toBeGreaterThan(shareAround(attention, 0.2) * 2);
	});

	test("a camera that moves doesn't make the background move", () => {
		const still = shareAround(look(person({ x: 0.7, behind: room() }), person({ x: 0.7, behind: room() })), 0.7);
		const panned = shareAround(look(person({ x: 0.7, behind: room(4) }), person({ x: 0.7 + 4 / WIDTH, behind: room(0) })), 0.7);
		expect(panned).toBeGreaterThan(0.45);
		expect(Math.abs(panned - still)).toBeLessThan(0.2);
	});

	test("a cut isn't movement", () => {
		const cut = look(person({ x: 0.3, behind: room() }), warmWall);
		expect(shareAround(cut, 0.3)).toBeGreaterThan(0.5);
	});

	test("what is known counts for most", () => {
		const attention = look(person({ x: 0.2, behind: room() }));
		const { columns, rows } = attention;
		const known = focusOn({ attention, known: cellsInBox({ columns, rows, x: 0.8, y: 0.5, width: 0.1, height: 0.2 }) });
		expect(bestPlace(known)).toBeGreaterThan(0.7);
		expect(known.weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 4);
		// Off the picture: nothing is known then.
		expect(focusOn({ attention, known: cellsInBox({ columns, rows, x: 2, y: 0.5, width: 0.1, height: 0.2 }) })).toBe(attention);
	});
});
