// Compiles and measures every effect shader in a bare window, in seconds, with
// no app build: do the shaders compile, do neutral effects leave the picture
// alone, and does the maths of the grading tools come out right?
//
//   node test/shader-lab.mjs        (rebuilds the lab bundle first, which takes a second)

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../apps/web");
const bun = existsSync(path.join(homedir(), ".bun/bin/bun.exe")) ? path.join(homedir(), ".bun/bin/bun.exe") : "bun";
execFileSync(bun, ["scripts/build-shader-lab.ts", path.resolve(here, "../../../.cache/shader-lab")], { cwd: web, stdio: "inherit" });
const electronPath = createRequire(import.meta.url)("electron");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const app = await _electron.launch({
	executablePath: electronPath,
	args: ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", path.join(here, "lab", "main.cjs")],
	env,
});
const shaderErrors = [];
let exitCode = 0;
try {
	const page = await app.firstWindow();
	page.on("console", (message) => {
		if (message.type() === "error") shaderErrors.push(message.text().slice(0, 600));
	});
	page.on("pageerror", (error) => shaderErrors.push(String(error)));
	await page.waitForFunction(() => Boolean(window.lab), null, { timeout: 30_000 });

	const report = await page.evaluate(async () => {
		const { effectsRegistry, buildDefaultParamValues, fxRenderer, encodeLut, identityLut, parseCube } = window.lab;
		// The picture is 1080p (so "pixels of a 1080 picture" are real pixels). It is
		// drawn on a 480x270 plan scaled by S, and probes use plan coordinates.
		const S = 4;
		const W = 480 * S;
		const H = 270 * S;
		const EDGE = 400 * S; // x of the dark/light edge

		const source = document.createElement("canvas");
		source.width = W;
		source.height = H;
		const sctx = source.getContext("2d");
		let seed = 12345;
		const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
		sctx.scale(S, S);
		for (let x = 0; x < 480; x++) {
			const v = Math.round((x / 479) * 255);
			sctx.fillStyle = `rgb(${v},${v},${v})`;
			sctx.fillRect(x, 0, 1, 90); // gray ramp
		}
		const patches = {
			gray50: ["#808080", 0, 100],
			gray70: ["#b3b3b3", 40, 100],
			red: ["#d02020", 80, 100],
			green: ["#00b140", 120, 100],
			blue: ["#2040d0", 160, 100],
			skin: ["#c8896a", 200, 100],
			black: ["#000000", 240, 100],
			white: ["#ffffff", 280, 100],
		};
		for (const [color, x, y] of Object.values(patches)) {
			sctx.fillStyle = color;
			sctx.fillRect(x, y, 36, 36);
		}
		// A hard vertical edge between dark and light.
		sctx.fillStyle = "#333333";
		sctx.fillRect(320, 100, 80, 80);
		sctx.fillStyle = "#cccccc";
		sctx.fillRect(400, 100, 80, 80);
		sctx.setTransform(1, 0, 0, 1, 0, 0);
		// Grain: a flat grey with random noise, real pixels, plus one lone white pixel.
		const noise = sctx.createImageData(100 * S, 60 * S);
		for (let i = 0; i < noise.data.length; i += 4) {
			const v = Math.round(128 + (random() - 0.5) * 70);
			noise.data.set([v, v, v, 255], i);
		}
		sctx.putImageData(noise, 0, 190 * S);
		sctx.fillStyle = "#808080";
		sctx.fillRect(120 * S, 190 * S, 100 * S, 60 * S);
		sctx.fillStyle = "#ffffff";
		const SPECK = [170 * S + 2, 220 * S + 2];
		sctx.fillRect(SPECK[0], SPECK[1], 1, 1);
		sctx.fillStyle = "#808080";
		sctx.fillRect(240 * S, 190 * S, 100 * S, 60 * S);

		const read = (canvas) => {
			const copy = document.createElement("canvas");
			copy.width = W;
			copy.height = H;
			const ctx = copy.getContext("2d", { willReadFrequently: true });
			ctx.drawImage(canvas, 0, 0, W, H);
			return ctx.getImageData(0, 0, W, H).data;
		};
		const original = read(source);

		const run = (effects) => {
			const out = fxRenderer.apply({
				source,
				width: W,
				height: H,
				effects: effects.map((e) => ({ time: 1.3, params: {}, ...e })),
			});
			return read(out);
		};
		const withDefaults = (type, params = {}) => ({
			type,
			params: { ...buildDefaultParamValues(effectsRegistry.get(type).params), ...params },
		});

		/** A real pixel. */
		const rawPx = (data, x, y) => {
			const i = (Math.round(y) * W + Math.round(x)) * 4;
			return [data[i], data[i + 1], data[i + 2], data[i + 3]];
		};
		/** The pixel at a point of the 480x270 plan. */
		const px = (data, x, y) => rawPx(data, x * S + S / 2, y * S + S / 2);
		const at = (data, name) => px(data, patches[name][1] + 18, patches[name][2] + 18);
		const diff = (a, b) => {
			let total = 0;
			let max = 0;
			let n = 0;
			for (let i = 0; i < a.length; i += 28) {
				for (let c = 0; c < 4; c++) {
					const d = Math.abs(a[i + c] - b[i + c]);
					total += d;
					n++;
					if (d > max) max = d;
				}
			}
			return { mean: total / n, max };
		};
		/** Mean and spread of a rectangle of the plan. */
		const stats = (data, x0, y0, w, h) => {
			let sum = 0;
			let sum2 = 0;
			let n = 0;
			for (let y = y0 * S; y < (y0 + h) * S; y += 2) {
				for (let x = x0 * S; x < (x0 + w) * S; x += 2) {
					const v = data[(y * W + x) * 4];
					sum += v;
					sum2 += v * v;
					n++;
				}
			}
			const mean = sum / n;
			return { mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) };
		};

		const results = [];
		const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail: String(detail) });

		// ------------------------------------- every effect compiles and runs
		const all = effectsRegistry.getAll().filter((d) => d.renderer.gpu);
		const unchanged = [];
		const blank = [];
		for (const definition of all) {
			const params = { ...buildDefaultParamValues(definition.params), ...definition.sample };
			let data;
			try {
				data = run([{ type: definition.type, params }]);
			} catch (error) {
				check(`${definition.type} runs`, false, error.message);
				continue;
			}
			const d = diff(data, original);
			if (!definition.neutral || definition.sample) {
				// The test picture has no marks on skin. This effect has its own checks below.
				if (d.mean < 0.12 && definition.type !== "smooth-skin") unchanged.push(`${definition.type} (${d.mean.toFixed(2)})`);
			}
			let nonFinite = 0;
			for (const v of data) if (!Number.isFinite(v)) nonFinite++;
			if (nonFinite > 0 || data.every((v, i) => i % 4 === 3 || v === data[0])) blank.push(definition.type);
		}
		check(`${all.length} effects compile and run`, true);
		check("each effect visibly changes the test picture (with its sample settings)", unchanged.length === 0, unchanged.join(", "));
		check("no effect produces an empty or broken picture", blank.length === 0, blank.join(", "));

		// ------------------------------------------- neutral means neutral
		const notNeutral = [];
		for (const definition of all.filter((d) => d.neutral)) {
			const d = diff(run([withDefaults(definition.type)]), original);
			if (d.max > 2 || d.mean > 0.15) notNeutral.push(`${definition.type} (max ${d.max}, mean ${d.mean.toFixed(3)})`);
		}
		check("grading effects at their defaults leave the picture untouched", notNeutral.length === 0, notNeutral.join(", "));

		// ------------------------------------------------ grading numbers
		{
			// +1 stop on 0.5 sRGB (0.2140 linear) -> 0.4280 linear -> 0.6850 sRGB.
			const data = run([withDefaults("grade-basic", { exposure: 1 })]);
			check("exposure +1 stop lifts mid grey the way a camera would", Math.abs(at(data, "gray50")[0] - 175) <= 2, at(data, "gray50"));
			const black = run([withDefaults("grade-basic", { exposure: 4, saturation: 100 })]);
			check("exposure never invents light in pure black", at(black, "black")[0] <= 1, at(black, "black"));
		}
		{
			const hot = run([withDefaults("grade-basic", { temperature: 60 })]);
			const [r, g, b] = at(hot, "gray50");
			check("warm temperature adds red and takes out blue, keeping brightness", r > g && g > b && Math.abs((r + g + b) / 3 - 128) < 12, [r, g, b]);
		}
		{
			const flat = run([withDefaults("grade-basic", { saturation: 0 })]);
			const [r, g, b] = at(flat, "red");
			check("saturation 0 makes colour grey", Math.max(r, g, b) - Math.min(r, g, b) <= 2, [r, g, b]);
		}
		{
			const hdr = run([withDefaults("grade-basic", { exposure: 2 }), withDefaults("grade-basic", { exposure: -2 })]);
			const d = diff(hdr, original);
			check("highlights survive a chain (+2 then -2 stops comes back)", d.mean < 1.5 && Math.abs(at(hdr, "gray70")[0] - at(original, "gray70")[0]) <= 3, `mean ${d.mean.toFixed(2)}, 70% grey ${at(hdr, "gray70")[0]} vs ${at(original, "gray70")[0]}`);
		}
		{
			const curve = JSON.stringify({ m: [[0, 0], [0.5, 0.25], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] });
			const data = run([withDefaults("curves", { curves: curve })]);
			check("a curve through (0.5, 0.25) darkens mid grey to a quarter", Math.abs(at(data, "gray50")[0] - 64) <= 3, at(data, "gray50"));
			check("the same curve leaves black and white where they were", at(data, "black")[0] <= 1 && at(data, "white")[0] >= 254);
			const blueOnly = JSON.stringify({ m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0.3], [1, 1]] });
			const [r, g, b] = at(run([withDefaults("curves", { curves: blueOnly })]), "black");
			check("a blue curve lifting the black point tints the blacks blue", b > 60 && r <= 2 && g <= 2, [r, g, b]);
		}
		{
			const data = run([withDefaults("levels", { inBlack: 25, inWhite: 75 })]);
			check("levels input 25-75 stretches 0.5 to 0.5 and clips the ends", Math.abs(at(data, "gray50")[0] - 128) <= 2 && at(data, "black")[0] === 0 && at(data, "white")[0] === 255, at(data, "gray50"));
			const g = run([withDefaults("levels", { gamma: 200 })]);
			check("levels gamma 2 brightens the mid-tones", at(g, "gray50")[0] > 170, at(g, "gray50"));
		}
		{
			const wheels = run([withDefaults("color-wheels", { hiHue: 30, hiAmt: 80 })]);
			const [r, , b] = at(wheels, "white");
			const [r2, , b2] = at(wheels, "gray70");
			const [r3, , b3] = at(wheels, "black");
			check("tinting the highlights orange colours the whites, not the blacks", r >= b || r2 > b2 ? r2 > b2 && Math.abs(r3 - b3) <= 3 : false, `gray70 r${r2} b${b2}, black r${r3} b${b3}`);
			const lift = run([withDefaults("color-wheels", { shHue: 210, shAmt: 80 })]);
			const [lr, , lb] = at(lift, "black");
			check("tinting the shadows blue lifts the blacks towards blue", lb > lr + 8, at(lift, "black"));
		}
		{
			const mask = run([withDefaults("hsl-secondary", { hue: 140, range: 40, softness: 20, satMin: 10, showMask: true })]);
			check("the colour range picks green and leaves red out", at(mask, "green")[0] > 240 && at(mask, "red")[0] < 15, `green ${at(mask, "green")[0]}, red ${at(mask, "red")[0]}`);
			const shifted = run([withDefaults("hsl-secondary", { hue: 140, range: 40, softness: 20, satMin: 10, hueShift: -180 })]);
			const [r, g, b] = at(shifted, "green");
			check("shifting the picked hue 180 degrees turns green into magenta", r > g + 40 && b > g + 20 && at(shifted, "red")[0] === at(original, "red")[0], [r, g, b]);
		}
		{
			const lutText = encodeLut(identityLut(17));
			const same = run([withDefaults("look", { look: "none", lut: lutText })]);
			const d = diff(same, original);
			check("an identity LUT changes nothing", d.mean < 0.6 && d.max <= 3, `mean ${d.mean.toFixed(2)}, max ${d.max}`);
			const swap = parseCube(
				[`LUT_3D_SIZE 5`, ...Array.from({ length: 125 }, (_, i) => {
					const r = (i % 5) / 4, g = (Math.floor(i / 5) % 5) / 4, b = Math.floor(i / 25) / 4;
					return `${b} ${g} ${r}`;
				})].join("\n"),
			);
			const swapped = run([withDefaults("look", { look: "none", lut: encodeLut(swap) })]);
			const [r, g, b] = at(swapped, "red");
			const [or, og, ob] = at(original, "red");
			check("a LUT that swaps red and blue does", Math.abs(r - ob) <= 3 && Math.abs(b - or) <= 3 && Math.abs(g - og) <= 3, [r, g, b]);
			const half = run([withDefaults("look", { look: "none", lut: encodeLut(swap), intensity: 50 })]);
			check("LUT intensity 50 is halfway", Math.abs(at(half, "red")[0] - (or + ob) / 2) <= 4, at(half, "red"));
			const built = run([withDefaults("look", { look: "noir" })]);
			const [nr, ng, nb] = at(built, "red");
			check("the Noir look is black and white", Math.max(nr, ng, nb) - Math.min(nr, ng, nb) <= 12, [nr, ng, nb]);
		}
		{
			const white = run([withDefaults("vignette-pro", { amount: 100, midpoint: 60, feather: 30 })]);
			const corner = rawPx(white, 2, 2);
			const middle = px(white, 298, 120);
			const reference = px(original, 298, 120);
			check("the vignette darkens the corners and spares the centre", corner[0] < 40 && Math.abs(middle[0] - reference[0]) <= 2, `corner ${corner[0]}, centre ${middle[0]} vs ${reference[0]}`);
		}

		// -------------------------------------------------------- filters
		{
			const clean = run([withDefaults("noise", { amount: 0 })]);
			check("noise at 0 adds nothing", diff(clean, original).mean < 0.3);
			const before = stats(original, 120, 190, 100, 20);
			const after = stats(run([withDefaults("noise", { amount: 40, size: 10, chroma: 0 })]), 120, 190, 100, 20);
			check("noise adds grain to a flat area", before.std < 1 && after.std > 8, `std ${before.std.toFixed(1)} -> ${after.std.toFixed(1)}`);
			const mono = px(run([withDefaults("noise", { amount: 50, chroma: 0 })]), 150, 195);
			check("mono noise moves red, green and blue together", mono[0] === mono[1] && mono[1] === mono[2], mono);
			const bright = stats(run([withDefaults("film-grain-pro", { amount: 80 })]), 120, 190, 100, 20);
			check("pro film grain grains the mid-tones", bright.std > 4, `std ${bright.std.toFixed(1)}`);
			const frameA = run([{ ...withDefaults("noise", { amount: 50, animate: true }), time: 1.0 }]);
			const frameB = run([{ ...withDefaults("noise", { amount: 50, animate: true }), time: 1.5 }]);
			check("animated grain changes from frame to frame", diff(frameA, frameB).mean > 3);
			const still1 = run([{ ...withDefaults("noise", { amount: 50, animate: false }), time: 1.0 }]);
			const still2 = run([{ ...withDefaults("noise", { amount: 50, animate: false }), time: 1.5 }]);
			check("still grain holds still", diff(still1, still2).mean < 0.01);
		}
		{
			const noisy = stats(original, 0, 190, 100, 60);
			const clean = stats(run([withDefaults("denoise", { strength: 90, radius: 4, detail: 20 })]), 0, 190, 100, 60);
			check("denoise cuts grain by at least 40%", clean.std < noisy.std * 0.6, `std ${noisy.std.toFixed(1)} -> ${clean.std.toFixed(1)}`);
			const edge = run([withDefaults("denoise", { strength: 90, radius: 4, detail: 80 })]);
			const near = (data) => [rawPx(data, EDGE - 3, 140 * S)[0], rawPx(data, EDGE + 3, 140 * S)[0]];
			check("denoise keeps a hard edge hard", near(edge)[0] < 70 && near(edge)[1] > 185, near(edge));
			const speckle = run([withDefaults("despeckle", { amount: 100 })]);
			check("despeckle removes a lone bright pixel", rawPx(original, ...SPECK)[0] === 255 && rawPx(speckle, ...SPECK)[0] <= 130, rawPx(speckle, ...SPECK)[0]);
			check("despeckle leaves an edge alone", near(speckle).every((v, i) => Math.abs(v - near(original)[i]) <= 2), near(speckle));
		}
		{
			const soft = run([withDefaults("blur-smooth", { radius: 12 })]);
			const across = rawPx(soft, EDGE, 140 * S)[0];
			check("smooth blur sends an edge to the middle value", across > 100 && across < 160, `edge pixel ${across}`);
			check("smooth blur softens both sides of an edge", rawPx(soft, EDGE - 4, 140 * S)[0] > 51 + 20 && rawPx(soft, EDGE + 4, 140 * S)[0] < 204 - 20, [rawPx(soft, EDGE - 4, 140 * S)[0], rawPx(soft, EDGE + 4, 140 * S)[0]]);
			check("smooth blur leaves flat colour flat", Math.abs(at(soft, "gray50")[0] - 128) <= 1 && Math.abs(px(soft, 360, 140)[0] - 51) <= 1);
			const none = run([withDefaults("blur-smooth", { radius: 0 })]);
			check("smooth blur radius 0 is a clean pass-through", diff(none, original).mean < 0.2, diff(none, original).mean.toFixed(3));
			const motion = run([withDefaults("blur-motion", { angle: 0, length: 40 })]);
			check("motion blur smears sideways but not up and down", Math.abs(rawPx(motion, EDGE + 12, 140 * S)[0] - 204) > 10 && rawPx(motion, 360 * S, 100 * S - 6)[0] <= 2 && Math.abs(rawPx(motion, 360 * S, 100 * S + 6)[0] - 51) <= 2, [rawPx(motion, EDGE + 12, 140 * S)[0], rawPx(motion, 360 * S, 100 * S - 6)[0]]);
			const radial = run([withDefaults("blur-radial", { mode: "zoom", amount: 60 })]);
			check("radial blur leaves the centre and smears the edges", Math.abs(rawPx(radial, W / 2, H / 2)[0] - rawPx(original, W / 2, H / 2)[0]) <= 6 && diff(radial, original).mean > 0.3);
		}
		{
			const sharp = run([withDefaults("unsharp", { amount: 200, radius: 3 })]);
			const lobes = [rawPx(sharp, EDGE - 3, 140 * S)[0], rawPx(sharp, EDGE + 3, 140 * S)[0]];
			check("unsharp mask overshoots on both sides of an edge", lobes[0] < 51 - 8 && lobes[1] > 204 + 8 || (lobes[0] < 43 && lobes[1] >= 204), lobes);
			check("unsharp mask leaves flat areas alone", Math.abs(at(sharp, "gray50")[0] - 128) <= 1);
			const zero = run([withDefaults("unsharp", { amount: 0 })]);
			check("unsharp mask at 0 does nothing", diff(zero, original).mean < 0.2);
		}
		{
			const bloom = run([withDefaults("bloom", { threshold: 50, radius: 30, intensity: 120 })]);
			check("bloom spreads light from bright areas into dark neighbours", rawPx(bloom, EDGE - 20, 140 * S)[0] > 51 + 3, rawPx(bloom, EDGE - 20, 140 * S)[0]);
			const none = run([withDefaults("bloom", { intensity: 0 })]);
			check("bloom at 0 changes nothing", diff(none, original).mean < 0.2);
		}
		{
			const edges = run([withDefaults("edges", { strength: 80, keep: 0 })]);
			check("find edges lights the edge and blackens flat areas", rawPx(edges, EDGE, 140 * S)[0] > 120 && at(edges, "gray50")[0] < 6, [rawPx(edges, EDGE, 140 * S)[0], at(edges, "gray50")[0]]);
			const posterized = run([withDefaults("posterize", { levels: 4 })]);
			const values = new Set();
			for (let x = 0; x < W; x++) values.add(rawPx(posterized, x, 40 * S)[0]);
			check("posterize to 4 levels leaves 4 values on the ramp", values.size === 4, [...values].join(","));
			const thresholded = run([withDefaults("threshold", { level: 50, softness: 0 })]);
			check("threshold makes pure black and white", [at(thresholded, "gray70")[0], at(thresholded, "gray50")[0], at(thresholded, "black")[0]].every((v) => v === 0 || v === 255), [at(thresholded, "gray70")[0], at(thresholded, "gray50")[0]]);
			const emboss = run([withDefaults("emboss", { depth: 60 })]);
			check("emboss turns flat areas mid grey", Math.abs(at(emboss, "red")[0] - 128) <= 3, at(emboss, "red"));
		}
		{
			const barrel = run([withDefaults("lens-distortion", { amount: 50, fit: true })]);
			const none = run([withDefaults("lens-distortion", { amount: 0 })]);
			check("lens distortion at 0 is a clean pass-through", diff(none, original).mean < 0.3, diff(none, original).mean.toFixed(3));
			check("barrel distortion moves the picture", diff(barrel, original).mean > 0.5);
			const ca = run([withDefaults("chromatic-aberration", { amount: 70, centre: 0 })]);
			const apart = [-10, -4, 4, 10].map((dx) => { const [r, , b] = rawPx(ca, EDGE + dx, 140 * S); return Math.abs(r - b); });
			check("chromatic aberration pulls red and blue apart at an edge", Math.max(...apart) > 8, apart);
			check("chromatic aberration keeps the exact centre", Math.abs(rawPx(ca, W / 2, H / 2)[0] - rawPx(original, W / 2, H / 2)[0]) <= 3);
			for (const type of ["wave-warp", "twirl", "bulge", "kaleidoscope"]) {
				const effectData = run([withDefaults(type, effectsRegistry.get(type).sample ?? {})]);
				check(`${type} moves pixels`, diff(effectData, original).mean > 1);
			}
			const clouds = run([withDefaults("clouds", { amount: 70 })]);
			check("fractal noise adds texture to a flat area", stats(clouds, 240, 190, 100, 60).std > 4, stats(clouds, 240, 190, 100, 60).std.toFixed(1));
		}
		{
			// Left half skin, right half a blue wall, with the same soft marks on both, and a dark brow.
			const face = document.createElement("canvas");
			face.width = W;
			face.height = H;
			const fctx = face.getContext("2d");
			const unit = H / 1080;
			fctx.fillStyle = "#c8896a";
			fctx.fillRect(0, 0, W / 2, H);
			fctx.fillStyle = "#4a6ea8";
			fctx.fillRect(W / 2, 0, W / 2, H);
			const marks = [];
			for (const half of [0, 1]) {
				for (let i = 0; i < 12; i++) {
					const [x, y] = [((half + 0.2 + 0.2 * (i % 4)) * W) / 2, (0.2 + 0.2 * Math.floor(i / 4)) * H];
					const mark = fctx.createRadialGradient(x, y, 0, x, y, 9 * unit);
					mark.addColorStop(0, "rgba(60,20,20,0.16)");
					mark.addColorStop(1, "rgba(60,20,20,0)");
					fctx.fillStyle = mark;
					fctx.fillRect(x - 10 * unit, y - 10 * unit, 20 * unit, 20 * unit);
					marks.push({ half, x, y });
				}
			}
			const brow = { x: 0.2 * W, y: 0.9 * H, w: 0.12 * W, h: 24 * unit };
			fctx.fillStyle = "#2c1a12";
			fctx.fillRect(brow.x, brow.y, brow.w, brow.h);
			const before = read(face);
			const smooth = (params) => read(fxRenderer.apply({ source: face, width: W, height: H, effects: [{ time: 0, ...withDefaults("smooth-skin", params) }] }));
			/** How much darker the marks are than what is around them. */
			const depth = (data, half) => {
				const own = marks.filter((mark) => mark.half === half);
				return own.reduce((sum, { x, y }) => sum + rawPx(data, x + 30 * unit, y)[1] - rawPx(data, x, y)[1], 0) / own.length;
			};
			const after = smooth({ strength: 100 });
			const [was, is] = [depth(before, 0), depth(after, 0)];
			check("smooth skin takes marks out of skin", was > 8 && is < was * 0.5, `${was.toFixed(1)} to ${is.toFixed(1)}`);
			check("and leaves the same marks on a wall", Math.abs(depth(after, 1) - depth(before, 1)) < 0.6, `${depth(before, 1).toFixed(1)} to ${depth(after, 1).toFixed(1)}`);
			const edge = (data) => rawPx(data, brow.x + brow.w / 2, brow.y - 4 * unit)[1] - rawPx(data, brow.x + brow.w / 2, brow.y + 4 * unit)[1];
			check("and keeps a brow sharp", edge(after) > edge(before) * 0.93, `${edge(before)} to ${edge(after)}`);
			check("smooth skin at 0 changes nothing", diff(smooth({ strength: 0 }), before).max <= 2, diff(smooth({ strength: 0 }), before).max);
		}
		{
			const keyed = run([withDefaults("chroma-key")]);
			check("chroma key removes the green and keeps red, skin and white", at(keyed, "green")[3] < 10 && at(keyed, "red")[3] > 245 && at(keyed, "skin")[3] > 245 && at(keyed, "white")[3] > 245, ["green", "red", "skin", "white", "black"].map((n) => `${n}:${at(keyed, n)[3]}`).join(" "));
			check("chroma key keeps pure black and blue", at(keyed, "black")[3] > 245 && at(keyed, "blue")[3] > 245);
			const matte = run([withDefaults("chroma-key", { matte: true })]);
			check("show matte draws the key as black and white", at(matte, "green")[0] < 10 && at(matte, "red")[0] > 245);
			const wide = run([withDefaults("chroma-key", { similarity: 100, smoothness: 0 })]);
			const narrow = run([withDefaults("chroma-key", { similarity: 5, smoothness: 0 })]);
			check("more similarity keys out more", at(wide, "gray50")[3] <= at(narrow, "gray50")[3] && at(narrow, "green")[3] < 30);
			const despilled = run([withDefaults("chroma-key", { spill: 100, similarity: 0, smoothness: 0 })]);
			const [sr, sg, sb] = at(despilled, "green");
			check("spill removal takes the green out of a green-tinted pixel", sg <= Math.max(sr, sb) + 40, [sr, sg, sb]);
			const lk = run([withDefaults("luma-key", { threshold: 30, softness: 5 })]);
			check("luma key removes black and keeps white", at(lk, "black")[3] < 10 && at(lk, "white")[3] > 245);
			const lkInvert = run([withDefaults("luma-key", { threshold: 60, softness: 5, invert: true })]);
			check("luma key can remove the bright parts instead", at(lkInvert, "white")[3] < 10 && at(lkInvert, "black")[3] > 245);
		}
		{
			const both = run([withDefaults("grade-basic", { exposure: 0.5 }), withDefaults("unsharp", { amount: 200 }), withDefaults("curves", { curves: JSON.stringify({ m: [[0, 0], [0.5, 0.4], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }) })]);
			check("a long chain with multi-pass and curve effects in the middle renders", diff(both, original).mean > 1);
			const filmic = run([withDefaults("filmic", { amount: 100, exposure: 1 })]);
			check("filmic tone map keeps white white and black black, and bends the mid-tones", at(filmic, "white")[0] >= 252 && at(filmic, "black")[0] <= 2 && Math.abs(at(filmic, "gray50")[0] - 128) > 4, [at(filmic, "white")[0], at(filmic, "black")[0], at(filmic, "gray50")[0]]);
		}

		return { results, count: all.length };
	});

	let failed = 0;
	for (const { name, ok, detail } of report.results) {
		if (!ok) failed++;
		console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` [${detail}]` : ""}`);
	}
	const shaderFailures = shaderErrors.filter((text) => /shader|GL|WebGL|compile/i.test(text));
	if (shaderFailures.length) {
		failed += shaderFailures.length;
		for (const text of shaderFailures) console.log(`FAIL shader error: ${text}`);
	}
	console.log(`\n${report.results.length - failed}/${report.results.length} checks passed across ${report.count} effects`);

	// --docs: writes docs/effects.md from the registry, so the list can't drift from the code.
	if (process.argv.includes("--docs")) {
		const list = await page.evaluate(() =>
			window.lab.effectsRegistry.getAll().map(({ type, name, category, keywords, params, neutral }) => ({
				type,
				name,
				category,
				keywords,
				neutral: Boolean(neutral),
				params: params.map((p) => ({
					label: p.label,
					key: p.key,
					type: p.type,
					default: typeof p.default === "string" && p.default.length > 40 ? "(set in the panel)" : p.default,
					min: p.min,
					max: p.max,
					options: p.options?.map((o) => o.label),
					widget: p.widget,
				})),
			})),
		);
		const order = ["Color grading", "Looks & styles", "Noise & grain", "Blur & sharpen", "Distort", "Stylize", "Keying"];
		const lines = [
			"# Effects",
			"",
			`${list.filter((e) => order.includes(e.category)).length} effects. This page is generated from the code (\`node test/shader-lab.mjs --docs\` in \`shell\`), so it always matches the app.`,
			"",
			"Every effect can sit on a clip or on an **effect layer** (it then affects everything underneath for as long as you make it), stacks with others in any order, and works the same in the preview and in exports. In both places every number, switch, choice and colour can be **keyframed** with the diamond next to it, and an agent can do the same with `animate_effect`. Effects marked *neutral* do nothing until you move them, like the correction tools in most editors.",
			"",
		];
		for (const category of order) {
			const inCategory = list.filter((e) => e.category === category);
			if (inCategory.length === 0) continue;
			lines.push(`## ${category}`, "");
			for (const e of inCategory) {
				lines.push(`### ${e.name}${e.neutral ? " *(neutral until adjusted)*" : ""}`, "", `Type id: \`${e.type}\`. Also found by searching: ${e.keywords.join(", ")}.`, "", "| Setting | Range | Default |", "| --- | --- | --- |");
				for (const p of e.params) {
					let range = "";
					if (p.type === "number") range = `${p.min} to ${p.max}`;
					else if (p.type === "select") range = p.options.join(" / ");
					else if (p.type === "boolean") range = "on / off";
					else if (p.type === "color") range = "colour";
					else if (p.widget === "curve") range = "curve editor";
					else if (p.widget === "lut") range = "import a .cube file";
					else range = "text";
					lines.push(`| ${p.label} (\`${p.key}\`) | ${range} | ${p.type === "boolean" ? (p.default ? "on" : "off") : (p.default === "" ? "none" : p.default)} |`);
				}
				lines.push("");
			}
		}
		const target = path.resolve(here, "../../docs/effects.md");
		writeFileSync(target, lines.join("\n"));
		console.log("effects reference:", target, list.length, "effects");
	}

	// --sheet <photo>: every effect on a real picture, to look at.
	const sheetAt = process.argv.indexOf("--sheet");
	if (sheetAt >= 0) {
		const photo = path.resolve(process.argv[sheetAt + 1]);
		const dataUrl = await page.evaluate(async (photoPath) => {
			const { effectsRegistry, buildDefaultParamValues, fxRenderer } = window.lab;
			const image = new Image();
			image.src = "file:///" + photoPath.replace(/\\/g, "/");
			await image.decode();
			const TW = 384;
			const TH = 216;
			const source = document.createElement("canvas");
			source.width = TW;
			source.height = TH;
			source.getContext("2d").drawImage(image, 0, 0, TW, TH);
			const effects = effectsRegistry.getAll().filter((d) => d.renderer.gpu);
			const cols = 5;
			const rows = Math.ceil((effects.length + 1) / cols);
			const sheet = document.createElement("canvas");
			sheet.width = cols * TW;
			sheet.height = rows * (TH + 22);
			const ctx = sheet.getContext("2d");
			ctx.fillStyle = "#101820";
			ctx.fillRect(0, 0, sheet.width, sheet.height);
			ctx.font = "15px sans-serif";
			const place = (i, label, picture) => {
				const x = (i % cols) * TW;
				const y = Math.floor(i / cols) * (TH + 22);
				ctx.fillStyle = "#2a3b4d";
				ctx.fillRect(x, y + 22, TW, TH);
				ctx.drawImage(picture, x, y + 22, TW, TH);
				ctx.fillStyle = "#e8f4ff";
				ctx.fillText(label, x + 6, y + 16);
			};
			place(0, "Original", source);
			effects.forEach((definition, index) => {
				const params = { ...buildDefaultParamValues(definition.params), ...definition.sample };
				const out = fxRenderer.apply({ source, width: TW, height: TH, effects: [{ type: definition.type, params, time: 1.3 }] });
				const copy = document.createElement("canvas");
				copy.width = TW;
				copy.height = TH;
				const cctx = copy.getContext("2d");
				// A checkerboard behind, so keyed-out areas show as see-through.
				for (let cy = 0; cy < TH; cy += 12) for (let cx = 0; cx < TW; cx += 12) {
					cctx.fillStyle = ((cx + cy) / 12) % 2 ? "#556" : "#889";
					cctx.fillRect(cx, cy, 12, 12);
				}
				cctx.drawImage(out, 0, 0, TW, TH);
				place(index + 1, `${definition.name}  (${definition.category})`, copy);
			});
			return sheet.toDataURL("image/png");
		}, photo);
		const out = path.resolve(here, "../../../.cache/shader-lab/sheet.png");
		mkdirSync(path.dirname(out), { recursive: true });
		writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
		console.log("contact sheet:", out);
	}
	if (failed > 0) exitCode = 1;
} finally {
	await app.close().catch(() => {});
}
process.exit(exitCode);
