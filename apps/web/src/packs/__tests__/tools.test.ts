import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { fingerprint, humanize, slugify, titleCase } from "../glsl";
import { guessRange, niceStep, parseHex, toHex } from "../settings";
import { evaluateSize, MAX_BUFFER, sizeOf } from "../size-expression";
import { cleanPath, openZip } from "../zip";

const text = new TextEncoder();
/** A zip writer small enough to lie in. */
export function makeZip(files: Array<{ name: string; data: string | Uint8Array; claim?: number }>): Blob {
	const parts: Uint8Array[] = [];
	const index: Uint8Array[] = [];
	let offset = 0;
	for (const { name, data, claim } of files) {
		const raw = typeof data === "string" ? text.encode(data) : data;
		const packed = deflateRawSync(raw);
		const path = text.encode(name);
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(8, 8, true);
		local.setUint32(18, packed.length, true);
		local.setUint32(22, claim ?? raw.length, true);
		local.setUint16(26, path.length, true);
		const central = new DataView(new ArrayBuffer(46));
		central.setUint32(0, 0x02014b50, true);
		central.setUint16(10, 8, true);
		central.setUint32(20, packed.length, true);
		central.setUint32(24, claim ?? raw.length, true);
		central.setUint16(28, path.length, true);
		central.setUint32(42, offset, true);
		parts.push(new Uint8Array(local.buffer), path, packed);
		index.push(new Uint8Array(central.buffer), path);
		offset += 30 + path.length + packed.length;
	}
	const size = index.reduce((total, part) => total + part.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, size, true);
	end.setUint32(16, offset, true);
	return new Blob([...parts, ...index, new Uint8Array(end.buffer)] as BlobPart[]);
}

describe("zip", () => {
	test("reads files and drops paths that try to escape", async () => {
		const entries = await openZip(makeZip([{ name: "pack/a.glsl", data: "hello ".repeat(100) }, { name: "../../evil.fs", data: "x" }, { name: "C:\\windows\\evil.fs", data: "x" }]));
		expect(entries.map((entry) => entry.path)).toEqual(["pack/a.glsl"]);
		expect(new TextDecoder().decode(await entries[0].read())).toBe("hello ".repeat(100));
	});

	test("stops a file that unpacks to more than it says", async () => {
		const [entry] = await openZip(makeZip([{ name: "bomb.txt", data: "0".repeat(1_000_000), claim: 10 }]));
		await expect(entry.read()).rejects.toThrow("bigger than it says");
	});

	test("refuses absurd sizes and ordinary files", async () => {
		await expect(openZip(makeZip([1, 2, 3].map((n) => ({ name: `${n}.bin`, data: "x", claim: 400 * 1024 * 1024 }))))).rejects.toThrow("more than 1 GB");
		const [squeezed] = await openZip(makeZip([{ name: "a.txt", data: "x", claim: 100 * 1024 * 1024 }]));
		await expect(squeezed.read()).rejects.toThrow("suspicious size");
		await expect(openZip(new Blob(["not a zip at all"]))).rejects.toThrow("isn't a readable zip");
	});

	test("paths", () => {
		expect(cleanPath("./a//b/c.fs")).toBe("a/b/c.fs");
		expect(cleanPath("/etc/passwd")).toBeNull();
		expect(cleanPath("a/../b")).toBeNull();
	});
});

describe("buffer sizes", () => {
	test("work out sums without running code", () => {
		expect(evaluateSize("floor($WIDTH/4.0)", { WIDTH: 1922 })).toBe(480);
		expect(evaluateSize("max($WIDTH*0.25, 1.0) + -2 * (3 - 1)", { WIDTH: 100 })).toBe(21);
		expect(evaluateSize("process.exit(1)", {})).toBeNull();
		expect(evaluateSize("constructor", {})).toBeNull();
		expect(evaluateSize("(".repeat(5000), {})).toBeNull();
	});

	test("always end up as something the GPU can make", () => {
		expect(sizeOf("$WIDTH * 1000", 10, 1920, 1080, {})).toBe(MAX_BUFFER);
		expect(sizeOf("0", 10, 1920, 1080, {})).toBe(1);
		expect(sizeOf("nonsense(", 10, 1920, 1080, {})).toBe(10);
		expect(sizeOf("$WIDTH/$divide", 10, 1920, 1080, { divide: "8" })).toBe(240);
	});
});

describe("settings and names", () => {
	test("sliders get sensible ranges and steps", () => {
		expect(guessRange(0.3)).toEqual({ min: 0, max: 1 });
		expect(guessRange(-2)).toEqual({ min: -8, max: 8 });
		expect(niceStep(0, 1)).toBe(0.01);
		expect(niceStep(0, 1000)).toBe(1);
	});

	test("colours", () => {
		expect(toHex([1, 0.5, 0])).toBe("#ff8000");
		expect(parseHex("#ff000080").alpha).toBeCloseTo(0.5, 1);
	});

	test("names read well", () => {
		expect(humanize("blurAmount")).toBe("Blur amount");
		expect(titleCase("soft-circle")).toBe("Soft Circle");
		expect(slugify("CMYK Halftone-Lookaround")).toBe("cmyk-halftone-lookaround");
		expect(fingerprint("a")).not.toBe(fingerprint("b"));
		expect(fingerprint("a")).toHaveLength(10);
	});
});
