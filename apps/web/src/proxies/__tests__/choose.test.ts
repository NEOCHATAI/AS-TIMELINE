import { expect, test } from "bun:test";
import { proxySize, wantsProxy } from "../choose";

const video = (width: number, height: number) => ({ type: "video" as const, width, height });

test("light copies are for the videos that were asked for", () => {
	expect(wantsProxy({ asset: video(3840, 2160), mode: "off" })).toBe(false);
	expect(wantsProxy({ asset: video(3840, 2160), mode: "big" })).toBe(true);
	expect(wantsProxy({ asset: video(1080, 1920), mode: "big" })).toBe(false);
	expect(wantsProxy({ asset: video(1080, 1920), mode: "all" })).toBe(true);
	expect(wantsProxy({ asset: video(640, 360), mode: "all" })).toBe(false);
	expect(wantsProxy({ asset: { ...video(4000, 4000), type: "image" }, mode: "all" })).toBe(false);
});

test("a light copy keeps the shape, in even numbers", () => {
	expect(proxySize({ width: 3840, height: 2160 })).toEqual({ width: 960, height: 540 });
	expect(proxySize({ width: 2160, height: 3840 })).toEqual({ width: 540, height: 960 });
	expect(proxySize({ width: 2704, height: 1520 })).toEqual({ width: 960, height: 540 });
});
