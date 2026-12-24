import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExchangeFormat } from "../types";
import { Warnings } from "../warnings";
import { FORMAT_FILES, writeTimeline } from "../write";
import { RATES, sampleTimeline } from "./sample-timeline";

// What each format looked like when it was last checked by hand. After a change
// that is meant to alter the files: UPDATE_GOLDEN=1 bun test src/interchange
const FORMATS: ExchangeFormat[] = ["otio", "fcp7xml", "fcpxml", "edl", "srt", "vtt", "chapters"];

for (const format of FORMATS) {
	test(`${format} is written exactly as before`, () => {
		const text = writeTimeline({ format, timeline: sampleTimeline(RATES[2].rate), warnings: new Warnings() });
		const path = join(import.meta.dir, "golden", `sample-2997df.${FORMAT_FILES[format].extension}`);
		if (process.env.UPDATE_GOLDEN || !existsSync(path)) writeFileSync(path, text);
		const plain = (value: string) => value.replaceAll("\r\n", "\n");
		expect(plain(text)).toBe(plain(readFileSync(path, "utf8")));
	});
}
