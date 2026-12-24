import { describe, expect, test } from "bun:test";
import { transitionDefinitions } from "../definitions";
import type { LayerChange } from "../types";

const { linkTrackTransitions, resolveTransitions, transitionTail } =
	await import("../resolve");

const hidden = (change: LayerChange) =>
	change.opacity === 0 ||
	Math.abs(change.dx ?? 0) >= 1 ||
	Math.abs(change.dy ?? 0) >= 1 ||
	(change.mask?.kind === "circle" && change.mask.inverted
		? change.mask.amount === 1
		: change.mask?.amount === 0);

describe("transition definitions", () => {
	for (const definition of transitionDefinitions) {
		test(`${definition.type} neither pops in nor out`, () => {
			expect(hidden(definition.at(0).to)).toBe(true);

			const { to, flash } = definition.at(1);
			expect(to.opacity ?? 1).toBe(1);
			expect(Math.abs(to.dx ?? 0)).toBe(0);
			expect(Math.abs(to.dy ?? 0)).toBe(0);
			expect(to.scale ?? 1).toBeCloseTo(1);
			expect(Math.abs(to.rotate ?? 0)).toBe(0);
			expect(to.blur ?? 0).toBe(0);
			if (to.mask) {
				const inverted = to.mask.kind === "circle" && to.mask.inverted;
				expect(to.mask.amount).toBe(inverted ? 0 : 1);
			}
			expect(flash?.opacity ?? 0).toBeCloseTo(0);
		});
	}
});

const clip = (id: string, startTime: number, duration: number, extra = {}) => ({
	id,
	startTime,
	duration,
	...extra,
});
const fade = (duration: number) => ({ type: "fade", duration }) as never;

describe("linking clips", () => {
	test("touching clips share a transition and the first keeps playing", () => {
		const linked = linkTrackTransitions([
			clip("a", 0, 100_000),
			clip("b", 100_000, 100_000, { transitionIn: fade(40_000) }),
		]);
		expect(linked.get("b")?.in?.duration).toBe(40_000);
		expect(linked.get("a")?.out).toEqual({
			type: "fade",
			duration: 40_000,
			start: 100_000,
			paired: true,
			link: "b",
		});
		expect(transitionTail(linked.get("a"))).toBe(40_000);
	});

	test("a gap means the clip arrives on its own", () => {
		const linked = linkTrackTransitions([
			clip("a", 0, 100_000),
			clip("b", 200_000, 100_000, { transitionIn: fade(40_000) }),
		]);
		expect(linked.get("a")).toBeUndefined();
		expect(linked.get("b")?.in).toBeDefined();
	});

	test("it is never longer than either clip", () => {
		const linked = linkTrackTransitions([
			clip("a", 0, 10_000),
			clip("b", 10_000, 100_000, { transitionIn: fade(40_000) }),
		]);
		expect(linked.get("b")?.in?.duration).toBe(10_000);
	});

	test("going into the next clip beats leaving alone", () => {
		const linked = linkTrackTransitions([
			clip("a", 0, 100_000, { transitionOut: fade(30_000) }),
			clip("b", 100_000, 100_000, { transitionIn: fade(40_000) }),
		]);
		expect(linked.get("a")?.out?.paired).toBe(true);
	});

	test("leaving alone happens at the end of the clip", () => {
		const linked = linkTrackTransitions([
			clip("a", 0, 100_000, { transitionOut: fade(30_000) }),
		]);
		expect(linked.get("a")?.out).toMatchObject({ start: 70_000, paired: false });
		expect(transitionTail(linked.get("a"))).toBe(0);
		const active = resolveTransitions({
			transitions: linked.get("a"),
			clipStart: 0,
			time: 85_000,
		});
		expect(active?.changes[0]?.opacity).toBeCloseTo(0.5);
	});
});
