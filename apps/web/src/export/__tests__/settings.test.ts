import { describe, expect, test } from "bun:test";
import { codecFor, estimateBytes, EXPORT_PRESETS, exportSize, FORMAT_CODECS, formatBytes, formatRemaining, videoBitrate } from "../settings";

describe("export settings", () => {
	test("sizes keep the canvas shape and stay even", () => {
		expect(exportSize({ canvas: { width: 1080, height: 1920 }, shortSide: 720 })).toEqual({ width: 720, height: 1280 });
		expect(exportSize({ canvas: { width: 1920, height: 1080 }, shortSide: 2160 })).toEqual({ width: 3840, height: 2160 });
		const odd = exportSize({ canvas: { width: 1081, height: 607 } });
		expect([odd.width % 2, odd.height % 2]).toEqual([0, 0]);
	});

	test("a codec the format can't hold is replaced", () => {
		expect(codecFor({ format: "webm", codec: "avc" })).toBe("vp9");
		expect(codecFor({ format: "mp4", codec: "hevc" })).toBe("hevc");
	});

	test("every preset is a combination that works", () => {
		for (const { settings } of EXPORT_PRESETS) {
			const codecs = FORMAT_CODECS[settings.format];
			if (codecs.length > 0) expect(codecs).toContain(settings.codec);
		}
	});

	test("data rates sit in the range platforms ask for", () => {
		const at = (width: number, height: number, fps: number) =>
			videoBitrate({ width, height, fps, quality: "high", codec: "avc" }) / 1e6;
		expect(at(1920, 1080, 30)).toBeWithin(10, 20);
		expect(at(3840, 2160, 60)).toBeWithin(53, 90);
		expect(at(1920, 1080, 60)).toBeGreaterThan(at(1920, 1080, 30));
	});

	test("estimates read like sizes and times", () => {
		const bytes = estimateBytes({ settings: EXPORT_PRESETS[0].settings, size: { width: 1920, height: 1080 }, fps: 30, seconds: 60 });
		expect(formatBytes(bytes)).toBe("122 MB");
		expect(formatRemaining(42.4)).toBe("42 s left");
		expect(formatRemaining(3900)).toBe("1 h 5 min left");
	});
});
