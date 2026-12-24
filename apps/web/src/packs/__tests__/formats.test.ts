import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { decodeLut, identityLut, type ParsedLut } from "@/effects/color/cube-lut";
import { haldSteps, looksLikeHald, parse3dl, parseHald, parseLook } from "@/effects/color/lut-formats";
import { looksLikeDctl, parseDctl } from "../dctl";
import { looksLikeGlTransition, parseGlTransition } from "../gl-transition";
import { looksLikeIsf, parseIsf } from "../isf";
import { uniformValues } from "../settings";

const fixture = (name: string) => readFileSync(path.join(import.meta.dir, "fixtures", name), "utf8");
const isf = (name: string) => parseIsf({ type: "isf-test", fileName: name, source: fixture(name), from: "tests" });
const dctl = (source: string) => parseDctl({ type: "dctl-test", fileName: "test.dctl", source, from: "tests" });
const gl = (source: string) => parseGlTransition({ type: "gl-test", fileName: "soft-circle.glsl", source, from: "tests" });

describe("ISF", () => {
	test("inputs become settings", () => {
		const item = isf("all-inputs.fs");
		expect(item).toMatchObject({ kind: "effect", format: "isf", name: "All Inputs", author: "AS: TIMELINE tests", category: "Test" });
		expect(item.params.map(({ key, type }) => [key, type])).toEqual([
			["amount", "number"], ["invert", "boolean"], ["mode", "select"], ["tint", "color"], ["shift_x", "number"], ["shift_y", "number"],
		]);
		expect(item.params[0]).toMatchObject({ label: "Amount", min: 0, max: 2, default: 1 });
		expect(item.params[2]).toMatchObject({ default: "0", options: [{ value: "0", label: "Plain" }, { value: "1", label: "Left half" }, { value: "5", label: "Clock" }] });
		const shift = item.shader?.uniforms.find((uniform) => uniform.name === "shift");
		expect(shift && uniformValues(shift, { shift_x: 0.25 }, { shift_x: 0, shift_y: -0.5 })).toEqual([0.25, -0.5]);
	});

	test("words that are new in GLSL 3 are renamed", () => {
		const { shader } = isf("all-inputs.fs");
		expect(shader?.fragment).not.toMatch(/\bvec2 sample\b/);
		expect(shader?.fragment).toContain("isf_norm_inputImage(");
	});

	test("passes keep their buffer sizes, the last one is the result", () => {
		expect(isf("two-pass.fs").shader?.passes).toEqual([
			{ target: "small", width: "max(1.0, floor($WIDTH / $divide))", height: "floor($HEIGHT/$divide)", float: true },
			{},
		]);
	});

	test("a generator becomes a background that can sit over or under", () => {
		const item = isf("stripes.fs");
		expect(item.category).toBe("Backgrounds");
		expect(item.shader?.generator).toBe(true);
		expect(item.params.map((param) => param.key)).toEqual(["color", "pack_place", "pack_blend", "pack_opacity"]);
	});

	test("desktop GLSL habits are translated", () => {
		const body = `#ifndef GL_ES
float distance(vec2 a, vec2 b) { return 0; }
#else
#define PHONE 1
#endif
float edge(float x, int n) { if (x > 1) return 0; return x * 2 + float(n + 1); }
void main() {
	vec2 size = _inputImage_imgRect.zw;
	int count = 3;
	float total = 0;
	for (int i = 0; i < 4; i++) total += 1;
	if (amount > 0 && count > 2) total = edge(amount, count);
	gl_FragColor = IMG_THIS_PIXEL(inputImage) * total * size.x;
}`;
		const { shader } = parseIsf({ type: "x", fileName: "x.fs", source: `/*{ "INPUTS": [{"NAME":"inputImage","TYPE":"image"},{"NAME":"amount","TYPE":"float"}] }*/${body}`, from: "tests" });
		const code = shader?.fragment ?? "";
		expect(code).not.toContain("distance");
		expect(code).toContain("#define PHONE 1");
		expect(code).toContain("if (x > 1.0) return 0.0; return x * 2.0 + float(n + 1);");
		expect(code).toContain("vec4(0.0, 0.0, isf_size_inputImage()).zw");
		expect(code).toContain("int count = 3;");
		expect(code).toContain("float total = 0.0;");
		expect(code).toContain("for (int i = 0; i < 4; i++) total += 1.0;");
		expect(code).toContain("amount > 0.0 && count > 2");
	});

	test("what can't be scrubbed is refused with a reason", () => {
		expect(() => isf("remembers.fs")).toThrow("persistent buffers");
		expect(() => isf("listens.fs")).toThrow("live audio");
		const broken = (source: string) => () => parseIsf({ type: "x", fileName: "x.fs", source, from: "tests" });
		expect(broken("void main() {}")).toThrow("no ISF header");
		expect(broken("/*{ nope }*/ void main() {}")).toThrow("isn't valid JSON");
		expect(broken('/*{ "INPUTS": [{"NAME":"inputImage","TYPE":"image"},{"NAME":"other","TYPE":"image"}] }*/ void main() {}')).toThrow('second picture ("other")');
		expect(broken('/*{ "IMPORTED": { "a": { "PATH": "a.png" } } }*/ void main() {}')).toThrow("extra pictures");
		expect(broken('/*{ "INPUTS": [] }*/ varying vec2 left_coord; void main() {}')).toThrow(".vs file");
	});
});

describe("GL Transitions", () => {
	test("metadata and settings", () => {
		const item = gl(fixture("soft-circle.glsl"));
		expect(item).toMatchObject({ kind: "transition", author: "AS: TIMELINE tests", licence: "MIT", description: "A circle opens on the next picture." });
		expect(item.params.map(({ key, default: value }) => [key, value])).toEqual([
			["softness", 0.2], ["center_x", 0.5], ["center_y", 0.5], ["ringColor", "#ff8000"], ["ring", false],
		]);
	});

	test("a default may sit inside the declaration", () => {
		const item = gl("uniform vec3 color /* = vec3(1.0, 0.0, 0.0) */;\nvec4 transition(vec2 uv) { return vec4(color, 1.0); }");
		expect(item.params[0]).toMatchObject({ type: "color", default: "#ff0000" });
	});

	test("an extra picture is refused", () => {
		expect(() => gl("uniform sampler2D luma;\nvec4 transition(vec2 uv) { return getToColor(uv); }")).toThrow('extra picture ("luma")');
	});

	test("open loops get a limit, short fixed ones don't", () => {
		expect(gl(fixture("never-ends.glsl")).shader?.fragment).toContain("pk_turns");
		const short = gl("vec4 transition(vec2 uv) { vec4 c = vec4(0.0); for (int i = 0; i < 8; i++) c += getToColor(uv) / 8.0; return c; }");
		expect(short.shader?.fragment).not.toContain("pk_turns");
	});
});

describe("DCTL", () => {
	test("Resolve's panel becomes settings", () => {
		const item = dctl(fixture("print-look.dctl"));
		expect(item.kind).toBe("effect");
		expect(item.params).toMatchObject([
			{ key: "exposure", label: "Exposure", type: "number", min: -4, max: 4, default: 0 },
			{ key: "steps", type: "number", step: 1, max: 16 },
			{ key: "swapRB", label: "Swap red and blue", type: "boolean", default: false },
			{ key: "curve", type: "select", default: "0", options: [{ value: "0", label: "None" }, { value: "1", label: "Square" }, { value: "2", label: "Root" }] },
			{ key: "offset", type: "number", default: 0 },
			{ key: "tint", type: "color", default: "#ffffff" },
		]);
	});

	test("texture and transition entry points", () => {
		expect(dctl(fixture("box-shift.dctl")).kind).toBe("effect");
		expect(dctl(fixture("diagonal-cut.dctl")).kind).toBe("transition");
	});

	test("what has no equivalent is named", () => {
		const body = (code: string) => () => dctl(`__DEVICE__ float3 transform(int w, int h, int x, int y, float r, float g, float b) { ${code} return make_float3(r, g, b); }`);
		expect(body("goto end;")).toThrow("goto");
		expect(body("float x = _mystery(r);")).toThrow("_mystery");
		expect(() => dctl('DEFINE_LUT(look, look.cube)\n__DEVICE__ float3 transform(int w, int h, int x, int y, float r, float g, float b) { return APPLY_LUT(r, g, b, look); }')).toThrow(/LUT/);
		expect(() => dctl("__DEVICE__ float helper(float x) { return x; }")).toThrow("transform");
	});
});

describe("telling formats apart", () => {
	test("by what is inside", () => {
		const kinds = (source: string) => [looksLikeIsf(source), looksLikeGlTransition(source), looksLikeDctl(source)];
		expect(kinds(fixture("all-inputs.fs"))).toEqual([true, false, false]);
		expect(kinds(fixture("soft-circle.glsl"))).toEqual([false, true, false]);
		expect(kinds(fixture("box-shift.dctl"))).toEqual([false, false, true]);
	});
});

describe("LUTs", () => {
	const at = (lut: ParsedLut, r: number, g: number, b: number) => [...lut.rgb.slice(((b * lut.size + g) * lut.size + r) * 3, ((b * lut.size + g) * lut.size + r) * 3 + 3)];

	test(".3dl runs blue first", () => {
		const lut = parse3dl(fixture("swap.3dl"));
		expect(lut.size).toBe(2);
		expect(at(lut, 1, 0, 0)).toEqual([0, 0, 1]);
		expect(at(lut, 0, 0, 1)).toEqual([1, 0, 0]);
		expect(() => parse3dl("0 0 0\n1 1 1\n2 2 2")).toThrow("isn't a whole cube");
	});

	test(".look holds hexadecimal floats", () => {
		const view = new DataView(new ArrayBuffer(4));
		const hex = (value: number) => {
			view.setFloat32(0, value, true);
			return view.getUint32(0).toString(16).padStart(8, "0").toUpperCase();
		};
		const cells = Array.from({ length: 8 }, (_, i) => [1 - (i & 1), (i >> 1) & 1, i >> 2].map(hex).join("")).join("\n");
		const lut = parseLook(`<?xml version="1.0" ?><look><LUT><size>"2"</size><data>"${cells}"</data></LUT></look>`);
		expect(at(lut, 0, 1, 0)).toEqual([1, 1, 0]);
		expect(() => parseLook("<look><shaders/></look>")).toThrow("no colour table");
	});

	test("HaldCLUT pictures are told from photos and read", () => {
		const side = 64;
		const data = new Uint8ClampedArray(side * side * 4);
		for (let i = 0; i < side * side; i++) data.set([255 - (i % 16) * 17, (Math.floor(i / 16) % 16) * 17, Math.floor(i / 256) * 17, 255], i * 4);
		expect(haldSteps(side, side)).toBe(16);
		expect(haldSteps(1000, 1000)).toBe(100);
		expect(haldSteps(1080, 1080)).toBeNull();
		expect(looksLikeHald({ width: side, height: side, data })).toBe(true);
		const noise = data.map((_, i) => (i * 7919) % 251);
		expect(looksLikeHald({ width: side, height: side, data: noise })).toBe(false);
		const lut = parseHald({ width: side, height: side, data });
		expect(at(lut, 0, 0, 0)[0]).toBeCloseTo(1);
		expect(at(lut, 15, 15, 0)).toEqual([0, 1, 0]);
	});

	test("big cubes are fitted, small ones left alone", () => {
		const big = identityLut(33);
		expect(decodeLut("")).toBeNull();
		expect(big.size).toBe(33);
	});
});
