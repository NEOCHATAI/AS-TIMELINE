// Checks the passes that remake whole pictures against pictures where the right
// answer is known: moving scenes are drawn at three moments, and the one in the
// middle is rebuilt from the other two. A shaken picture is steadied and compared
// with the still one, and clips filmed in 3D have to land where the maths says.
//
//   node test/picture-lab.mjs

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../apps/web");
const out = path.resolve(here, "../../../.cache/picture-lab");
const bun = existsSync(path.join(homedir(), ".bun/bin/bun.exe")) ? path.join(homedir(), ".bun/bin/bun.exe") : "bun";
execFileSync(bun, ["build", "scripts/picture-lab-entry.ts", "--outdir", out, "--target", "browser", "--format", "esm", "--external", "opencut-wasm"], { cwd: web, stdio: "ignore" });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await _electron.launch({
	executablePath: createRequire(import.meta.url)("electron"),
	args: ["--mute-audio", "--disable-features=CalculateNativeWinOcclusion", path.join(here, "lab", "main.cjs"), "picture.html"],
	env,
});
let failed = 0;
try {
	const page = await app.firstWindow();
	page.on("console", (message) => message.type() === "error" && console.log("page:", message.text().slice(0, 900)));
	page.on("pageerror", (error) => console.log("page:", String(error)));
	await page.waitForFunction(() => Boolean(window.pictureLab), null, { timeout: 30_000 });

	const results = await page.evaluate(() => {
		const { GlKit, drawInBetween } = window.pictureLab;
		const W = 1920;
		const H = 1080;
		const random = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
		const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
		const texture = (w, h, seed, hue) => {
			const made = canvas(w, h);
			const context = made.getContext("2d");
			const next = random(seed);
			context.fillStyle = `hsl(${hue} 30% 45%)`;
			context.fillRect(0, 0, w, h);
			for (let i = 0; i < (w * h) / 2600; i++) {
				const size = 6 + next() * 70;
				context.fillStyle = `hsl(${hue + next() * 60} ${20 + next() * 50}% ${15 + next() * 70}%)`;
				context.beginPath();
				context.ellipse(next() * w, next() * h, size, size * (0.3 + next() * 0.7), next() * 3, 0, 7);
				context.fill();
			}
			return made;
		};
		const far = texture(2600, 1700, 3, 200);
		const near = texture(700, 700, 9, 20);
		const scenes = {
			pan: (c, t) => c.drawImage(far, -300 + 40 * t, -200 + 12 * t),
			"fast pan": (c, t) => c.drawImage(far, -300 + 150 * t, -200),
			"zoom and turn": (c, t) => {
				c.translate(W / 2, H / 2);
				c.rotate(0.05 * t);
				c.scale(1 + 0.06 * t, 1 + 0.06 * t);
				c.drawImage(far, -1300, -850);
			},
			"passing object": (c, t) => {
				c.drawImage(far, -300 - 18 * t, -200);
				c.save();
				c.beginPath();
				c.arc(800 + 70 * t, 540 - 20 * t, 260, 0, 7);
				c.clip();
				c.drawImage(near, 450 + 70 * t, 190 - 20 * t);
				c.restore();
			},
		};
		const draw = (scene, t) => {
			const made = canvas(W, H);
			const context = made.getContext("2d", { willReadFrequently: true });
			scene(context, t);
			return made;
		};
		const pixels = (source) => {
			const copy = canvas(W, H);
			const context = copy.getContext("2d", { willReadFrequently: true });
			context.drawImage(source, 0, 0);
			return context.getImageData(0, 0, W, H).data;
		};
		const score = (a, b) => {
			let sum = 0;
			let n = 0;
			for (let y = 60; y < H - 60; y += 2) {
				for (let x = 160; x < W - 160; x += 2) {
					const i = (y * W + x) * 4;
					for (let c = 0; c < 3; c++) sum += (a[i + c] - b[i + c]) ** 2;
					n += 3;
				}
			}
			return 10 * Math.log10((255 * 255) / Math.max(1e-3, sum / n));
		};
		const kit = new GlKit();
		if (!kit.start()) return { error: "no WebGL2" };
		kit.resize({ width: W, height: H });
		const gl = kit.canvas.getContext("webgl2");
		const rows = [];
		let version = 0;
		const make = (before, after, mix, mode) => {
			version++;
			const ok = drawInBetween({
				kit,
				before: kit.upload({ key: "before", source: before, version }),
				after: kit.upload({ key: "after", source: after, version }),
				width: W,
				height: H,
				mix,
				mode,
				to: null,
			});
			if (!ok) throw new Error("the shader didn't run");
			return kit.canvas;
		};
		for (const [name, scene] of Object.entries(scenes)) {
			for (const mix of name === "pan" ? [0.5, 0.25] : [0.5]) {
				const [before, after, truth] = [draw(scene, 0), draw(scene, 1), pixels(draw(scene, mix))];
				const blend = score(pixels(make(before, after, mix, "blend")), truth);
				const flow = score(pixels(make(before, after, mix, "flow")), truth);
				const shot = name === "passing object" && mix === 0.5 ? kit.canvas.convertToBlob({ type: "image/png" }) : null;
				rows.push({ name, mix, blend, flow, shot });
			}
		}
		const [one, two] = [draw(scenes.pan, 0), draw((c) => c.drawImage(near, 0, 0, W, H), 0)];
		const cut = score(pixels(make(one, two, 0.3, "flow")), pixels(one));
		const average = (key) => {
			const { framebuffer, texture, width, height } = kit.surfaces.get(key);
			gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
			const all = new Float32Array(width * height * 4);
			gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, all);
			return all.reduce((sum, value, index) => (index % 4 === 2 ? sum + value : sum), 0) / (width * height);
		};
		const mismatch = { cut: average("settled-0") };
		make(draw(scenes["passing object"], 0), draw(scenes["passing object"], 1), 0.5, "flow");
		mismatch.object = average("settled-0");
		const started = performance.now();
		for (let i = 0; i < 20; i++) make(one, two, 0.3, "flow");
		gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
		const ms = (performance.now() - started) / 20;
		const asText = async (row) => {
			if (!row.shot) return { ...row, shot: null };
			const bytes = new Uint8Array(await (await row.shot).arrayBuffer());
			let text = "";
			for (const byte of bytes) text += String.fromCharCode(byte);
			return { ...row, shot: btoa(text) };
		};
		return Promise.all(rows.map(asText)).then((done) => ({ rows: done, cut, ms, mismatch }));
	});
	if (results.error) throw new Error(results.error);

	const rest = await page.evaluate(async () => {
		const { GlKit, drawSteady, SpaceStage, space } = window.pictureLab;
		const [W, H] = [1280, 720];
		const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
		const read = (source) => {
			const copy = canvas(source.width, source.height);
			const context = copy.getContext("2d", { willReadFrequently: true });
			context.drawImage(source, 0, 0);
			return context.getImageData(0, 0, copy.width, copy.height).data;
		};
		const difference = (a, b, margin) => {
			let [sum, n] = [0, 0];
			for (let y = margin; y < H - margin; y++) {
				for (let x = margin; x < W - margin; x++) {
					const i = (y * W + x) * 4;
					for (let c = 0; c < 3; c++) sum += (a[i + c] - b[i + c]) ** 2;
					n += 3;
				}
			}
			return 10 * Math.log10((255 * 255) / Math.max(1e-3, sum / n));
		};

		// ---- steadying: put a shifted, turned and zoomed picture back in its place
		const scene = (context) => {
			context.fillStyle = "#2a5a78";
			context.fillRect(-W, -H, 3 * W, 3 * H);
			for (let i = 0; i < 260; i++) {
				context.fillStyle = `hsl(${(i * 47) % 360} 45% ${25 + ((i * 13) % 50)}%)`;
				context.beginPath();
				context.arc((i * 211) % W, (i * 137) % H, 8 + ((i * 7) % 40), 0, 7);
				context.fill();
			}
		};
		const still = canvas(W, H);
		scene(still.getContext("2d"));
		const correction = { dx: 0.021, dy: -0.034, rotation: 2.4, scale: 1.07 };
		// The shaken frame is the still one with the correction undone.
		const shaken = canvas(W, H);
		const c = shaken.getContext("2d");
		c.translate(W / 2, H / 2);
		c.scale(1 / correction.scale, 1 / correction.scale);
		c.rotate((-correction.rotation * Math.PI) / 180);
		c.translate(-correction.dx * W - W / 2, -correction.dy * H - H / 2);
		scene(c);
		const kit = new GlKit();
		kit.start();
		kit.resize({ width: W, height: H });
		drawSteady({ kit, picture: kit.upload({ key: "shaken", source: shaken, version: 1 }), width: W, height: H, correction, to: null });
		const truth = read(still);
		const steady = { before: difference(read(shaken), truth, 90), after: difference(read(kit.canvas), truth, 90) };

		// ---- clips in space: five coloured dots on a card
		const card = canvas(800, 450);
		const k = card.getContext("2d");
		k.fillStyle = "#202020";
		k.fillRect(0, 0, 800, 450);
		const dots = [["#ff0000", 60, 50], ["#00ff00", 740, 50], ["#0000ff", 740, 400], ["#ffff00", 60, 400], ["#ff00ff", 400, 225]];
		for (const [colour, x, y] of dots) {
			k.fillStyle = colour;
			k.beginPath();
			k.arc(x, y, 14, 0, 7);
			k.fill();
		}
		const placed = { centerX: 700, centerY: 330, width: 800, height: 450, rotationDegrees: 12, flipX: false, flipY: false };
		const layer = (change = {}) => ({ type: "layer", textureId: "card", transform: placed, opacity: 1, blendMode: "normal", effectPassGroups: [], mask: null, ...change });
		const textures = new Map([["card", { kind: "external", id: "card", source: card, width: 800, height: 450 }]]);
		const stage = new SpaceStage();
		if (!stage.isReady()) return { error: "no WebGL2" };
		const size = { width: W, height: H };
		const film = ({ where, settings, layers = [layer()], more = [] }) => {
			const camera = space.placeCamera({ settings: settings && { ...space.STANDARD_CAMERA, ...settings }, canvas: size });
			const placement = space.placeClip({ space: where, pivot: { x: placed.centerX, y: placed.centerY }, camera });
			const clips = [...more.map((one) => ({ layers: one.layers, placement: space.placeClip({ space: one.where, pivot: { x: placed.centerX, y: placed.centerY }, camera }) })), { layers, placement }];
			return { pixels: read(stage.film({ clips, camera, textures })), placement };
		};
		const middleOf = (pixels, colour) => {
			const want = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));
			let [sx, sy, n] = [0, 0, 0];
			for (let y = 0; y < H; y++) {
				for (let x = 0; x < W; x++) {
					const i = (y * W + x) * 4;
					if (pixels[i + 3] > 200 && Math.abs(pixels[i] - want[0]) + Math.abs(pixels[i + 1] - want[1]) + Math.abs(pixels[i + 2] - want[2]) < 120) {
						sx += x + 0.5;
						sy += y + 0.5;
						n++;
					}
				}
			}
			return n > 20 ? { x: sx / n, y: sy / n } : null;
		};
		const worst = ({ pixels, placement }) => {
			const [cos, sin] = [Math.cos((12 * Math.PI) / 180), Math.sin((12 * Math.PI) / 180)];
			return Math.max(
				...dots.map(([colour, x, y]) => {
					const [dx, dy] = [x - 400, y - 225];
					const at = space.project({ placement, x: placed.centerX + dx * cos - dy * sin, y: placed.centerY + dx * sin + dy * cos });
					if (at.x < 20 || at.y < 20 || at.x > W - 20 || at.y > H - 20) return 0;
					const seen = middleOf(pixels, colour);
					return seen ? Math.hypot(seen.x - at.x, seen.y - at.y) : 999;
				}),
			);
		};
		const flat = { rotateX: 0, rotateY: 0, depth: 0 };
		const reference = canvas(W, H);
		const r = reference.getContext("2d");
		r.translate(placed.centerX, placed.centerY);
		r.rotate((12 * Math.PI) / 180);
		r.drawImage(card, -400, -225);
		const alphaAt = (pixels, x, y) => pixels[(Math.round(y) * W + Math.round(x)) * 4 + 3];
		const turned = { rotateX: 25, rotateY: -48, depth: 160 };
		const view = { orbit: 20, rise: 12, x: 60, lens: 42, roll: 5 };
		const results = {
			unturned: difference(read(reference), film({ where: flat }).pixels, 0),
			turned: worst(film({ where: turned })),
			filmed: worst(film({ where: turned, settings: view })),
		};
		// Half see-through, and a mask that keeps the left half of the canvas.
		const mask = canvas(W, H);
		mask.getContext("2d").fillRect(0, 0, placed.centerX, H);
		textures.set("mask", { kind: "external", id: "mask", source: mask, width: W, height: H });
		const masked = film({ where: flat, layers: [layer({ opacity: 0.5, mask: { textureId: "mask", feather: 0, inverted: false } })] }).pixels;
		const inverted = film({ where: flat, layers: [layer({ mask: { textureId: "mask", feather: 0, inverted: true } })] }).pixels;
		results.mask = [alphaAt(masked, placed.centerX - 100, placed.centerY), alphaAt(masked, placed.centerX + 100, placed.centerY), alphaAt(inverted, placed.centerX - 100, placed.centerY), alphaAt(inverted, placed.centerX + 100, placed.centerY)];
		// A layer the engine has to draw first comes out in the same place.
		window.flatSources.set("card", card);
		const plain = { ...placed, rotationDegrees: 0 };
		const viaEngine = film({ where: turned, layers: [layer({ transform: plain, effectPassGroups: [[]] })] });
		const direct = film({ where: turned, layers: [layer({ transform: plain })] });
		results.viaEngine = difference(viaEngine.pixels, direct.pixels, 0);
		// Focus: sharp at the focus depth, soft far behind it, and nothing gets lighter or darker.
		const far = { rotateX: 0, rotateY: 0, depth: 1200 };
		const lit = (pixels, at) => (pixels[at * 4] * pixels[at * 4 + 3]) / 255;
		const contrast = (pixels) => {
			let sum = 0;
			for (let y = 200; y < 460; y++) for (let x = 400; x < 1000; x++) sum += (lit(pixels, y * W + x) - lit(pixels, y * W + x + 1)) ** 2;
			return sum;
		};
		const light = (pixels) => pixels.reduce((sum, value, index) => (index % 4 === 3 ? sum + value : sum), 0);
		const [crisp, soft, focused] = [film({ where: far }).pixels, film({ where: far, settings: { blur: 30 } }).pixels, film({ where: far, settings: { blur: 30, focus: 1200 } }).pixels];
		results.focus = { soft: contrast(soft) / contrast(crisp), focused: contrast(focused) / contrast(crisp), light: light(soft) / light(crisp) };
		// Edges at an angle are smooth: some pixels are partly covered.
		const edge = film({ where: turned }).pixels;
		let partly = 0;
		for (let i = 3; i < edge.length; i += 4) if (edge[i] > 20 && edge[i] < 235) partly++;
		results.partly = partly;
		const started = performance.now();
		for (let i = 0; i < 30; i++) {
			textures.set("card", { kind: "external", id: "card", source: card, version: i, width: 800, height: 450 });
			film({ where: { ...turned, rotateY: i } });
		}
		results.ms = (performance.now() - started) / 30;
		const shown = canvas(W, H);
		const s = shown.getContext("2d");
		s.fillStyle = "#6a7f94";
		s.fillRect(0, 0, W, H);
		const camera = space.placeCamera({ settings: { ...space.STANDARD_CAMERA, ...view, blur: 18 }, canvas: size });
		const clips = [900, 0].map((depth) => ({ layers: [layer()], placement: space.placeClip({ space: { rotateX: 0, rotateY: depth ? 30 : -30, depth }, pivot: { x: depth ? 820 : 500, y: 330 }, camera }) }));
		s.drawImage(stage.film({ clips, camera, textures }), 0, 0);
		return { steady, results, shot: shown.toDataURL("image/png").split(",")[1] };
	});
	if (rest.error) throw new Error(rest.error);
	writeFileSync(path.join(out, "space.png"), Buffer.from(rest.shot, "base64"));
	// A person-like shape in front of a room, and what a network would answer: a
	// small, slightly blurred picture of it. The cut has to follow the big one's edges.
	const cut = await page.evaluate(() => {
		const { GlKit, drawCut } = window.pictureLab;
		const [W, H] = [1920, 1080];
		const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
		const shape = (context, fill) => {
			context.fillStyle = fill;
			context.beginPath();
			context.ellipse(960, 380, 170, 220, 0, 0, 7);
			context.fill();
			context.beginPath();
			context.moveTo(560, 1080);
			context.quadraticCurveTo(620, 640, 960, 640);
			context.quadraticCurveTo(1300, 640, 1360, 1080);
			context.fill();
		};
		const alpha = canvas(W, H);
		const a = alpha.getContext("2d", { willReadFrequently: true });
		a.fillStyle = "#000";
		a.fillRect(0, 0, W, H);
		shape(a, "#fff");
		const picture = canvas(W, H);
		const p = picture.getContext("2d");
		const room = p.createLinearGradient(0, 0, W, H);
		room.addColorStop(0, "#1b4a3a");
		room.addColorStop(1, "#2f7d9a");
		p.fillStyle = room;
		p.fillRect(0, 0, W, H);
		const skin = p.createLinearGradient(700, 100, 1200, 1080);
		skin.addColorStop(0, "#f0c8a8");
		skin.addColorStop(1, "#a8503c");
		shape(p, skin);
		const small = canvas(896, 512);
		const s = small.getContext("2d");
		s.imageSmoothingQuality = "high";
		s.filter = "blur(1.2px)";
		s.drawImage(alpha, 0, 0, 896, 512);

		const kit = new GlKit();
		if (!kit.start()) return { error: "no WebGL2" };
		kit.resize({ width: W, height: H });
		const reader = canvas(W, H).getContext("2d", { willReadFrequently: true });
		const make = (look) => {
			drawCut({ kit, picture: kit.upload({ key: "p", source: picture, version: 1 }), matte: kit.upload({ key: "m", source: small, version: 1 }), next: null, mix: 0, cells: { width: 896, height: 512 }, look: { grow: 0, soften: 0, isInverted: false, ...look }, to: null });
			reader.globalCompositeOperation = "copy";
			reader.drawImage(kit.canvas, 0, 0);
			return reader.getImageData(0, 0, W, H).data;
		};
		const truth = a.getImageData(0, 0, W, H).data;
		const rough = canvas(W, H).getContext("2d");
		rough.imageSmoothingQuality = "high";
		rough.drawImage(small, 0, 0, W, H);
		const stretched = rough.getImageData(0, 0, W, H).data;
		// Only pixels near an edge say anything.
		const missBy = (read) => {
			let [sum, count] = [0, 0];
			for (let i = 0; i < truth.length; i += 4) {
				if (stretched[i] < 6 && truth[i] < 6) continue;
				if (stretched[i] > 249 && truth[i] > 249) continue;
				sum += Math.abs(read(i) - truth[i]);
				count++;
			}
			return sum / count;
		};
		const plain = make({});
		const shown = canvas(W, H);
		const context = shown.getContext("2d");
		context.fillStyle = "#ff40ff";
		context.fillRect(0, 0, W, H);
		context.drawImage(kit.canvas, 0, 0);
		// On magenta, a green or blue rim would be the old room.
		const over = context.getImageData(0, 0, W, H).data;
		let rim = 0;
		for (let i = 0; i < over.length; i += 4) if (over[i + 1] > over[i] + 12) rim++;
		const area = (pixels) => pixels.reduce((sum, value, index) => (index % 4 === 3 ? sum + value : sum), 0) / 255;
		const [size, bigger, smaller, turned] = [area(plain), area(make({ grow: 100 })), area(make({ grow: -100 })), area(make({ isInverted: true }))];
		const started = performance.now();
		for (let i = 0; i < 30; i++) make({});
		return {
			sharp: missBy((i) => plain[i + 3]),
			stretched: missBy((i) => stretched[i]),
			rim,
			sizes: { plain: size, bigger, smaller, turned: W * H - turned },
			ms: (performance.now() - started) / 30,
			shot: shown.toDataURL("image/png").split(",")[1],
		};
	});
	if (cut.error) throw new Error(cut.error);
	// Strands of hair with the wall showing between them, where a network only
	// says "about half". The wall's colour has to go, and the strands have to stay.
	const hair = await page.evaluate(() => {
		const { GlKit, drawCut } = window.pictureLab;
		const [W, H] = [1280, 720];
		const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
		const kit = new GlKit();
		if (!kit.start()) return { error: "no WebGL2" };
		kit.resize({ width: W, height: H });
		const pixels = (source) => {
			const shown = canvas(W, H).getContext("2d", { willReadFrequently: true });
			shown.fillStyle = "#ff40ff";
			shown.fillRect(0, 0, W, H);
			shown.drawImage(source, 0, 0, W, H);
			return shown.getImageData(0, 0, W, H).data;
		};
		const looks = { "dark hair, light wall": ["#e8e2d6", "#1c1310"], "fair hair, dark wall": ["#26303a", "#d8b878"], "brown hair, green wall": ["#5a8f4a", "#4a2c1c"] };
		return Object.entries(looks).map(([name, [wall, colour]], round) => {
			let seed = 7;
			const next = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
			const front = canvas(W, H);
			const f = front.getContext("2d");
			f.fillStyle = f.strokeStyle = colour;
			f.beginPath();
			f.ellipse(640, 420, 210, 260, 0, 0, 7);
			f.fill();
			for (let i = 0; i < 260; i++) {
				const from = next() * 6.283;
				const to = from + (next() - 0.5) * 0.5;
				const length = 20 + next() * 50;
				f.lineWidth = 0.8 + next() * 2.6;
				f.beginPath();
				f.moveTo(640 + 200 * Math.cos(from), 420 + 250 * Math.sin(from));
				f.quadraticCurveTo(640 + 220 * Math.cos(from), 420 + 270 * Math.sin(from), 640 + (205 + length) * Math.cos(to), 420 + (255 + length) * Math.sin(to));
				f.stroke();
			}
			const picture = canvas(W, H);
			const p = picture.getContext("2d");
			p.fillStyle = wall;
			p.fillRect(0, 0, W, H);
			p.drawImage(front, 0, 0);
			const small = canvas(896, 512);
			const s = small.getContext("2d");
			s.fillStyle = "#000";
			s.fillRect(0, 0, 896, 512);
			s.filter = "brightness(0) invert(1) blur(3px)";
			s.drawImage(front, 0, 0, 896, 512);
			// What using the small picture as it is would give.
			const plain = canvas(W, H);
			const q = plain.getContext("2d");
			q.drawImage(small, 0, 0, W, H);
			const shares = q.getImageData(0, 0, W, H);
			const own = p.getImageData(0, 0, W, H).data;
			for (let i = 0; i < own.length; i += 4) shares.data.set([own[i], own[i + 1], own[i + 2], shares.data[i]], i);
			q.putImageData(shares, 0, 0);
			drawCut({ kit, picture: kit.upload({ key: "p", source: picture, version: round }), matte: kit.upload({ key: "m", source: small, version: round }), next: null, mix: 0, cells: { width: 896, height: 512 }, look: { grow: 0, soften: 0, isInverted: false }, to: null });
			const [right, cut, naive] = [front, kit.canvas, plain].map(pixels);
			const missBy = (made) => {
				let [sum, count] = [0, 0];
				for (let i = 0; i < made.length; i += 4) {
					if (shares.data[i + 3] < 8 || shares.data[i + 3] > 247) continue;
					sum += Math.abs(made[i] - right[i]) + Math.abs(made[i + 1] - right[i + 1]) + Math.abs(made[i + 2] - right[i + 2]);
					count += 3;
				}
				return sum / count;
			};
			return { name, cut: missBy(cut), naive: missBy(naive) };
		});
	});
	if (hair.error) throw new Error(hair.error);
	writeFileSync(path.join(out, "cut.png"), Buffer.from(cut.shot, "base64"));
	const check = (title, run) => {
		try {
			run();
			console.log("ok  ", title);
		} catch (error) {
			failed++;
			console.log("FAIL", title, "-", error.message);
		}
	};
	for (const { name, cut: now, naive } of hair) {
		check(`cutting out ${name}: ${now.toFixed(1)} off, ${naive.toFixed(1)} without following the picture`, () => assert(now < naive * 0.6, "the wall is still there"));
	}
	for (const { name, mix, blend, flow, shot } of results.rows) {
		if (shot) writeFileSync(path.join(out, "in-between.png"), Buffer.from(shot, "base64"));
		check(`${name} at ${mix}: ${flow.toFixed(1)} dB, a plain blend gives ${blend.toFixed(1)} dB`, () => {
			assert(flow > 27, "too far from the real picture");
			assert(flow > blend + 6, "hardly better than blending");
		});
	}
	check(`a cut to another shot shows the nearer shot (${results.cut.toFixed(1)} dB)`, () => assert(results.cut > 40));
	const { steady, results: seen } = rest;
	check(`a shaken picture goes back in its place (${steady.before.toFixed(1)} dB before, ${steady.after.toFixed(1)} dB after)`, () => assert(steady.after > 32 && steady.after > steady.before + 12));
	check(`a 3D clip that isn't turned looks like a flat one (${seen.unturned.toFixed(1)} dB)`, () => assert(seen.unturned > 36));
	check(`turned clips land where they should (${seen.turned.toFixed(2)} px off, ${seen.filmed.toFixed(2)} px with a moved camera)`, () => assert(seen.turned < 1.5 && seen.filmed < 1.5));
	check(`see-through and masked (${seen.mask.join(", ")})`, () => {
		const [left, right, invertedLeft, invertedRight] = seen.mask;
		assert(Math.abs(left - 128) < 3 && right === 0 && invertedLeft === 0 && invertedRight === 255);
	});
	check(`layers drawn by the engine first end up in the same place (${seen.viaEngine.toFixed(1)} dB)`, () => assert(seen.viaEngine > 32));
	check(`background blur (${JSON.stringify(seen.focus)})`, () => assert(seen.focus.soft < 0.5 && seen.focus.focused > 0.97 && Math.abs(seen.focus.light - 1) < 0.02));
	check(`slanted edges are smooth (${seen.partly} partly covered pixels)`, () => assert(seen.partly > 400));
	check(`a cut-out follows the picture's edges (off by ${cut.sharp.toFixed(1)} of 255 there, stretched it would be ${cut.stretched.toFixed(1)})`, () => assert(cut.sharp < cut.stretched * 0.5));
	check(`nothing of the old background is left around it (${cut.rim} pixels)`, () => assert(cut.rim < 200));
	check(`it grows, shrinks and turns round (${JSON.stringify(cut.sizes, (_, value) => (typeof value === "number" ? Math.round(value) : value))})`, () => {
		const { plain, bigger, smaller, turned } = cut.sizes;
		assert(bigger > plain * 1.02 && smaller < plain * 0.98 && Math.abs(turned - plain) < plain * 0.01);
	});
	console.log(`cutting out one 1080p picture, with the read back, takes ${cut.ms.toFixed(1)} ms`);
	console.log(`filming one card at 720p, with the read back, takes ${seen.ms.toFixed(1)} ms`);
	console.log("average mismatch:", results.mismatch);
	console.log(`one 1080p picture takes ${results.ms.toFixed(1)} ms`);
} finally {
	await app.close();
}
process.exit(failed ? 1 : 0);
