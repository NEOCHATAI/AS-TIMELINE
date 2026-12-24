import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readTimeline } from "../read";
import { ExchangeError } from "../types";
import { Warnings } from "../warnings";
import { FORMAT_FILES, writeTimeline } from "../write";
import { RATES, sampleTimeline } from "./sample-timeline";

const read = (source: string, fileName = "bad.xml") =>
	readTimeline({ source, fileName, warnings: new Warnings() });

function expectRefused(source: string, message: RegExp, fileName?: string) {
	try {
		read(source, fileName);
	} catch (error) {
		expect(error).toBeInstanceOf(ExchangeError);
		expect((error as Error).message).toMatch(message);
		return;
	}
	throw new Error("The file was accepted.");
}

describe("files that aren't timelines", () => {
	test("empty and unknown files", () => {
		expectRefused("", /isn't a timeline/);
		expectRefused("just some notes", /isn't a timeline/, "notes.txt");
		expectRefused("{}", /isn't a timeline/, "data.json");
		expectRefused("<html><body/></html>", /not a timeline from Premiere/);
	});

	test("project files say how to export from their own program", () => {
		expectRefused("\u001f\u008bxxxx", /Final Cut Pro XML/, "edit.prproj");
		expectRefused("PK\u0003\u0004", /Export > Timeline/, "edit.drp");
		expectRefused("\u00d0\u00cf\u0011\u00e0", /AAF/, "edit.aaf");
	});
});

describe("unsafe files", () => {
	test("entities are refused, so nothing expands or loads", () => {
		const bomb = `<?xml version="1.0"?><!DOCTYPE xmeml [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><xmeml version="5"><sequence><name>&b;</name></sequence></xmeml>`;
		expectRefused(bomb, /./);
		const external = `<!DOCTYPE fcpxml [<!ENTITY x SYSTEM "file:///etc/passwd">]><fcpxml version="1.9"><project name="&x;"/></fcpxml>`;
		expectRefused(external, /./);
	});

	test("bottomless nesting is refused", () => {
		expectRefused(`<xmeml>${"<a>".repeat(5000)}${"</a>".repeat(5000)}</xmeml>`, /./);
		const stack = '{"OTIO_SCHEMA":"Stack.1","children":[';
		expectRefused(`{"OTIO_SCHEMA":"Timeline.1","tracks":${stack.repeat(20000)}${"]}".repeat(20000)}}`, /./, "deep.otio");
	});

	test("a sequence nested inside itself ends", () => {
		const source = `<xmeml version="5"><sequence id="s"><name>Loop</name><duration>10</duration><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><media><video><track><clipitem id="c"><name>again</name><start>0</start><end>10</end><in>0</in><out>10</out><sequence id="s"/></clipitem></track></video></media></sequence></xmeml>`;
		expect(read(source).timeline.name).toBe("Loop");
	});

	test("names that look like object internals are only names", () => {
		const source = `{"OTIO_SCHEMA":"Timeline.1","name":"__proto__","tracks":{"OTIO_SCHEMA":"Stack.1","children":[]},"__proto__":{"polluted":true}}`;
		expect(read(source, "x.otio").timeline.name).toBe("__proto__");
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
	});
});

describe("damaged files", () => {
	const fixture = (name: string) =>
		readFileSync(join(import.meta.dir, "fixtures/opentimelineio", name), "utf8");
	const sources = [
		...(["otio", "fcp7xml", "fcpxml", "edl", "srt", "vtt"] as const).map((format) => ({
			name: `sample.${FORMAT_FILES[format].extension}`,
			text: writeTimeline({ format, timeline: sampleTimeline(RATES[1].rate), warnings: new Warnings() }),
		})),
		...["premiere_example.xml", "fcpx_project.fcpxml", "resolve_effects_trimmed.otio", "no_spaces_test.edl"].map(
			(name) => ({ name, text: fixture(name) }),
		),
	];

	/** Whatever the damage, a file either opens or is refused politely. */
	function expectNoCrash({ name, text }: { name: string; text: string }) {
		let timeline: ReturnType<typeof read>["timeline"];
		try {
			timeline = read(text, name).timeline;
		} catch (error) {
			if (error instanceof ExchangeError) return;
			throw error;
		}
		for (const track of timeline.tracks) {
			for (const clip of track.clips) {
				for (const value of [clip.start, clip.duration, clip.sourceStart, clip.speed, clip.opacity, clip.transform.scaleX, clip.transform.x]) {
					if (!Number.isFinite(value)) throw new Error(`${name}: a clip has the value ${value}`);
				}
				expect(clip.duration).toBeGreaterThan(0);
				expect(clip.start).toBeGreaterThanOrEqual(0);
				expect(clip.speed).toBeGreaterThan(0);
			}
		}
	}

	for (const { name, text } of sources) {
		test(`${name} cut short`, () => {
			for (let part = 1; part < 12; part++) {
				expectNoCrash({ name, text: text.slice(0, Math.floor((text.length * part) / 12)) });
			}
		});

		test(`${name} with values blanked, negative, huge or missing`, () => {
			let seed = 7;
			const random = () => {
				seed = (seed * 1103515245 + 12345) % 2147483648;
				return seed / 2147483648;
			};
			const swaps = ["", "-1", "0", "1e999", "99999999999999999999", "NaN", "abc"];
			for (let round = 0; round < 40; round++) {
				const damaged = text.replace(/-?\d+(?:\.\d+)?/g, (value) =>
					random() < 0.08 ? swaps[Math.floor(random() * swaps.length)] : value,
				);
				expectNoCrash({ name, text: damaged });
			}
		});
	}
});
