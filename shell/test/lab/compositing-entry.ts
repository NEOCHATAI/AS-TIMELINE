// Draws masks, track mattes and motion blur where the right answer is known, in
// a bare window. Run by compositing-lab.mjs.

import type { MatteMode } from "../../../apps/web/src/compositing/types";
import { registerDefaultEffects } from "../../../apps/web/src/effects/definitions";
import { effectsRegistry } from "../../../apps/web/src/effects/registry";
import type { Mask } from "../../../apps/web/src/masks/types";
import { buildDefaultParamValues } from "../../../apps/web/src/params/registry";
import type { CanvasRenderer } from "../../../apps/web/src/services/renderer/canvas-renderer";
import { cutWithStencil } from "../../../apps/web/src/services/renderer/compositor/matte-picture";
import { drawMasks, drawMovedStroke, onCanvas } from "../../../apps/web/src/services/renderer/compositor/mask-picture";
import type { FrameDescriptor, FrameItemDescriptor, TextureUploadDescriptor } from "../../../apps/web/src/services/renderer/compositor/types";
import { runEffects } from "../../../apps/web/src/services/renderer/fx/limited-effects";
import { SpaceStage } from "../../../apps/web/src/services/renderer/space/space-stage";
import { type Matrix3, placeCamera } from "../../../apps/web/src/space/camera";

const [W, H] = [640, 360];
const FLAT = { centerX: W / 2, centerY: H / 2, width: 400, height: 200, rotationDegrees: 0, flipX: false, flipY: false };
const FULL = { ...FLAT, width: W, height: H };
const results: { name: string; isOk: boolean; detail: string }[] = [];

const close = (value: number, wanted: number, slack = 0.03) => Math.abs(value - wanted) <= slack;
function check(name: string, pairs: readonly (readonly [label: string, value: number, wanted: number])[], slack?: number): void {
	const off = pairs.filter(([, value, wanted]) => !close(value, wanted, slack));
	results.push({ name, isOk: off.length === 0, detail: off.map(([label, value, wanted]) => `${label}: ${value.toFixed(3)}, wanted ${wanted.toFixed(3)}`).join("; ") });
}

const canvas = (draw?: (context: OffscreenCanvasRenderingContext2D) => void): OffscreenCanvas => {
	const made = new OffscreenCanvas(W, H);
	const context = made.getContext("2d", { willReadFrequently: true });
	if (context) draw?.(context);
	return made;
};
/** Reads a pixel as red, green, blue and alpha from 0 to 1. */
function reader(source: CanvasImageSource): (x: number, y: number) => number[] {
	const data = canvas((context) => context.drawImage(source, 0, 0)).getContext("2d")?.getImageData(0, 0, W, H).data;
	return (x, y) => [0, 1, 2, 3].map((channel) => (data?.[(Math.round(y) * W + Math.round(x)) * 4 + channel] ?? 0) / 255);
}

// The clip is 400 by 200 in the middle, so half of it is a box from 220 to 420 and from 130 to 230.
const mask = (type: "rectangle" | "ellipse" | "diamond", { mode, ...params }: { mode?: Mask["mode"]; [key: string]: unknown } = {}): Mask =>
	({
		id: type,
		type,
		mode,
		params: { feather: 0, inverted: false, strokeColor: "#ff0000", strokeWidth: 0, strokeAlign: "center", centerX: 0, centerY: 0, width: 0.5, height: 0.5, rotation: 0, scale: 1, ...params },
	}) as Mask;
const spot = onCanvas({ width: W, height: H, transform: FLAT });
const shown = (...masks: Mask[]) => {
	const read = reader(canvas((context) => drawMasks({ context, masks, spot })));
	return (x: number, y: number) => read(x, y)[3];
};
const smooth = (from: number, to: number, value: number) => {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
/** From the middle of the diamond's lower right side straight outwards. */
const outwards = (distance: number): [number, number] => [370 - 0.5 + distance * 0.4472, 205 - 0.5 + distance * 0.8944];

function checkMasks(): void {
	const plain = shown(mask("rectangle"));
	check("a plain mask", [["inside", plain(320, 180), 1], ["outside", plain(210, 180), 0]]);

	const soft = shown(mask("rectangle", { feather: 40 }));
	check("a soft edge", [-15, -8, -1, 0, 7, 14].map((d) => [`${d} px in`, soft(220 + d, 180), smooth(-20, 20, d + 0.5)] as const));

	const outside = shown(mask("rectangle", { inverted: true, feather: 40 }));
	check("turned inside out", [["inside", outside(320, 180), 0], ["edge", outside(220, 180), 1 - smooth(-20, 20, 0.5)], ["far away", outside(20, 20), 1]]);

	for (const expansion of [12, -12, 60]) {
		const moved = shown(mask("diamond", { expansion }));
		check(`a diamond's edge moved by ${expansion}`, [[`${expansion - 2}`, moved(...outwards(expansion - 2)), 1], [`${expansion + 2}`, moved(...outwards(expansion + 2)), 0]], 0.02);
	}
	const smoothed = shown(mask("diamond", { expansion: 20, feather: 20 }));
	check("moved and soft", [14, 20, 26].map((d) => [`${d}`, smoothed(...outwards(d)), smooth(-10, 10, 20 - d)] as const), 0.08);

	const hole = shown(mask("rectangle"), mask("ellipse", { mode: "subtract", width: 0.2, height: 0.4 }));
	check("cutting one away", [["hole", hole(320, 180), 0], ["around it", hole(240, 180), 1], ["outside", hole(100, 180), 0]]);
	const both = shown(mask("rectangle"), mask("rectangle", { mode: "intersect", centerX: 0.25 }));
	check("only the overlap", [["overlap", both(380, 180), 1], ["first only", both(240, 180), 0], ["second only", both(480, 180), 0]]);
	const two = shown(mask("rectangle", { centerX: -0.25, width: 0.2 }), mask("rectangle", { centerX: 0.25, width: 0.2, opacity: 0.5 }));
	check("two, one half as strong", [["first", two(220, 180), 1], ["second", two(420, 180), 0.5], ["between", two(320, 180), 0]]);
	const away = shown(mask("rectangle", { mode: "subtract" }));
	check("cutting away from the whole clip", [["inside", away(320, 180), 0], ["outside", away(100, 180), 1]]);

	const turned = onCanvas({ width: W, height: H, transform: { ...FLAT, rotationDegrees: 90 } });
	const onSide = reader(canvas((context) => drawMasks({ context, masks: [mask("rectangle", { feather: 10 })], spot: turned })));
	check("in a turned clip", [["above", onSide(320, 90)[3], 1], ["to the side", onSide(400, 180)[3], 0]]);

	const line = reader(canvas((context) => drawMovedStroke({ context, spot, mask: mask("diamond", { expansion: 20, strokeWidth: 8 }) })));
	check("a line along a moved edge", [["on it", line(...outwards(20))[3], 1], ["red", line(...outwards(20))[0], 1], ["inside", line(...outwards(12))[3], 0], ["outside", line(...outwards(28))[3], 0]]);
}

function checkEffects(): void {
	registerDefaultEffects();
	const source = canvas((context) => {
		context.fillStyle = "rgb(200 100 50)";
		context.fillRect(0, 0, W, H);
	});
	const invert = { type: "invert", params: buildDefaultParamValues(effectsRegistry.get("invert").params), time: 0 };
	const all = reader(runEffects({ source, width: W, height: H, effects: [invert], box: FULL }))(320, 180);
	const run = (within: Mask[]) => reader(runEffects({ source, width: W, height: H, effects: [{ ...invert, within }], box: FULL }));
	const inside = run([mask("rectangle")]);
	check("an effect inside a mask", [["changed", inside(320, 180)[0], all[0]], ["untouched", inside(20, 20)[0], 200 / 255], ["still solid", inside(20, 20)[3], 1]], 0.01);
	const soft = run([mask("rectangle", { feather: 60 })]);
	check("its soft edge stays solid", [150, 160, 170].map((x) => [`${x}`, soft(x, 180)[3], 1] as const), 0.01);
	const twice = reader(runEffects({ source, width: W, height: H, box: FULL, effects: [{ ...invert, within: [mask("rectangle")] }, { ...invert, within: [mask("rectangle", { inverted: true })] }] }));
	check("two effects with their own masks", [["inside", twice(320, 180)[0], all[0]], ["outside", twice(20, 20)[0], all[0]]], 0.01);
}

function checkMattes(): void {
	const textures = new Map<string, TextureUploadDescriptor>();
	const add = (id: string, source: OffscreenCanvas): FrameItemDescriptor => {
		textures.set(id, { kind: "external", id, source, width: W, height: H });
		flat.sources.set(id, source);
		return { type: "layer", textureId: id, transform: FULL, opacity: 1, blendMode: "normal", effectPassGroups: [], mask: null };
	};
	const clip = { items: [add("clip", canvas((context) => {
		context.fillStyle = "#4080c0";
		context.fillRect(0, 0, W, H);
	}))], opaque: true };
	const stencil = { items: [add("stencil", canvas((context) => {
		context.fillStyle = "#ffffff";
		context.fillRect(100, 100, 100, 100);
		context.fillStyle = "#000000";
		context.fillRect(300, 100, 100, 100);
		context.fillStyle = "rgb(255 255 255 / 0.5)";
		context.fillRect(500, 100, 100, 100);
	}))], opaque: false };
	const wanted: [MatteMode, number[]][] = [
		["alpha", [1, 1, 0.5, 0]],
		["alpha-inverted", [0, 0, 0.5, 1]],
		["luma", [1, 0, 0.5, 0]],
		["luma-inverted", [0, 1, 0.5, 1]],
	];
	for (const [mode, wants] of wanted) {
		const id = `matte-${mode}`;
		cutWithStencil({ renderer: { width: W, height: H } as CanvasRenderer, id, textures, clip, stencil, mode });
		const texture = textures.get(id);
		const read = reader(canvas((context) => texture?.kind === "rendered" && texture.draw(context)));
		check(`stencil: ${mode}`, [150, 350, 550, 20].map((x, index) => [["white", "black", "half", "nothing"][index], read(x, 150)[3], wants[index]] as const), 0.02);
	}
}

function checkMotionBlur(): void {
	const textures = new Map<string, TextureUploadDescriptor>();
	const source = canvas((context) => {
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, W, H);
	});
	textures.set("card", { kind: "external", id: "card", source, width: W, height: H });
	const layer = { type: "layer" as const, textureId: "card", transform: { ...FLAT, width: 100, height: 100 }, opacity: 1, blendMode: "normal" as const, effectPassGroups: [], mask: null };
	const moved = (x: number): Matrix3 => [1, 0, -x, 0, 1, 0, 0, 0, 1];
	const placement = { forward: moved(0), back: moved(0), distance: 1, scale: 1 };
	const camera = placeCamera({ canvas: { width: W, height: H } });
	const stage = new SpaceStage();
	if (!stage.canBlur()) return void results.push({ name: "motion blur", isOk: false, detail: "this graphics card can't add up finely enough" });
	const film = (layers: (typeof layer)[]) => {
		const trail = Array.from({ length: 9 }, (_, index) => moved(-40 + index * 10));
		const picture = stage.film({ clips: [{ layers, placement, trail }], camera, textures });
		return picture && reader(picture);
	};
	// 100 wide and moving by 80: solid for 20 in the middle, then fading out over 80.
	const read = film([layer]);
	if (read) check("a card that moves by 80 px", [["middle", read(320, 180)[3], 1], ["halfway out", read(370, 180)[3], 0.5], ["almost gone", read(400, 180)[3], 0.125], ["gone", read(415, 180)[3], 0], ["above it", read(320, 120)[3], 0]], 0.03);
	const pair = film([layer, layer]);
	if (pair) check("two layers of one clip blur as one", [["halfway out", pair(370, 180)[3], 0.5]], 0.03);
}

/** Stands in for the engine: draws layers on a flat canvas. */
const flat = { canvas: new OffscreenCanvas(W, H), sources: new Map<string, OffscreenCanvas>() };

Object.assign(globalThis, {
	flatEngine: {
		canvas: flat.canvas,
		render({ width, height, clear, items }: FrameDescriptor) {
			const context = flat.canvas.getContext("2d");
			if (!context) return;
			const shade = clear.color[0] * 255;
			context.fillStyle = `rgb(${shade} ${shade} ${shade})`;
			context.fillRect(0, 0, width, height);
			for (const item of items) {
				const source = item.type === "layer" && flat.sources.get(item.textureId);
				if (source) context.drawImage(source, 0, 0, width, height);
			}
		},
	},
	compositingLab() {
		for (const [name, run] of Object.entries({ checkMasks, checkEffects, checkMattes, checkMotionBlur })) {
			try {
				run();
			} catch (error) {
				results.push({ name, isOk: false, detail: String(error) });
			}
		}
		return results;
	},
});
