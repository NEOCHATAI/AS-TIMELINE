// Films clips that stand in space, and clips that are blurred by their own
// movement. Each one keeps its own full-size picture and is drawn straight from it
// in perspective, so nothing goes soft or gets cut off at the canvas edge on the way.

import { getCompositorCanvas, renderFrame } from "opencut-wasm";
import { type Camera, multiply, type Matrix3, type Placement } from "@/space/camera";
import type { FrameItemDescriptor, QuadTransformDescriptor, TextureUploadDescriptor } from "../compositor/types";
import { identityKey } from "../compositor/identity-key";
import { GlKit, type Surface } from "../picture/gl-kit";
import type { MotionTrail } from "./motion-trail";

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;

/** One clip: its layers all lie in the same plane. */
export interface SpaceClip {
	layers: Layer[];
	placement: Placement;
	/** Set while the clip moves and has motion blur. */
	trail?: MotionTrail | null;
}

const FILM = `
uniform sampler2D u_picture;
uniform sampler2D u_white;
uniform sampler2D u_mask;
uniform mat3 u_toPicture;
uniform mat3 u_toCanvas;
uniform vec2 u_size;
uniform float u_opacity;
uniform float u_flat;
uniform float u_masked;
// Where the clip is at the end of a step of its movement. The step is drawn as one
// even smear, which is what makes a handful of steps look like a smooth blur.
uniform mat3 u_toPictureNext;
uniform mat3 u_toCanvasNext;
uniform float u_moving;

vec2 across(mat3 m, vec3 q, vec2 at, int axis) { return (m[axis].xy - at * m[axis].z) / q.z; }

// Makes the patch that a pixel covers longer by how far the clip moves meanwhile:
// the axes of the ellipse around all three. Texels, so that they are at right angles.
void smear(inout vec2 dx, inout vec2 dy, vec2 moved, vec2 texels) {
	vec2 a = dx * texels, b = dy * texels, c = moved * texels;
	vec3 sum = vec3(a.x * a.x + b.x * b.x + c.x * c.x, a.y * a.y + b.y * b.y + c.y * c.y, a.x * a.y + b.x * b.y + c.x * c.y);
	float middle = (sum.x + sum.y) * 0.5;
	float apart = length(vec2((sum.x - sum.y) * 0.5, sum.z));
	float angle = 0.5 * atan(sum.z * 2.0, sum.x - sum.y + 1e-9);
	vec2 along = vec2(cos(angle), sin(angle));
	dx = along * sqrt(middle + apart) / texels;
	dy = vec2(-along.y, along.x) * sqrt(max(middle - apart, 0.0)) / texels;
}

void main() {
	vec3 place = vec3(v_uv * u_size, 1.0);
	vec3 q = u_toPicture * place;
	colour = vec4(0.0);
	if (q.z <= 1e-7) return;
	vec2 at = q.xy / q.z;
	vec2 dx = across(u_toPicture, q, at, 0);
	vec2 dy = across(u_toPicture, q, at, 1);
	vec2 edge;
	if (u_moving > 0.5) {
		vec3 next = u_toPictureNext * place;
		if (next.z <= 1e-7) return;
		vec2 moved = next.xy / next.z - at;
		at += moved * 0.5;
		vec2 wide = max(sqrt(dx * dx + dy * dy + moved * moved), vec2(1e-9));
		edge = clamp((min(at + wide * 0.5, 1.0) - max(at - wide * 0.5, 0.0)) / wide, 0.0, 1.0);
		if (edge.x * edge.y <= 0.0) return;
		smear(dx, dy, moved, vec2(textureSize(u_picture, 0)));
	} else {
		// One pixel of the finished picture, measured on the clip: soft edges at any angle.
		vec2 pixel = max(sqrt(dx * dx + dy * dy), vec2(1e-9));
		edge = clamp(0.5 + min(at, 1.0 - at) / pixel, 0.0, 1.0);
	}
	float shown = edge.x * edge.y * u_opacity;
	if (shown <= 0.0) return;
	vec4 picture = textureGrad(u_picture, at, dx, dy);
	if (u_flat > 0.5) {
		vec3 behind = textureGrad(u_white, at, dx, dy).rgb - picture.rgb;
		picture.a = clamp(1.0 - (behind.r + behind.g + behind.b) / 3.0, 0.0, 1.0);
	}
	if (u_masked > 0.5) {
		vec3 c = u_toCanvas * place;
		vec2 on = c.xy / c.z;
		vec2 mx = across(u_toCanvas, c, on, 0);
		vec2 my = across(u_toCanvas, c, on, 1);
		if (u_moving > 0.5) {
			vec3 n = u_toCanvasNext * place;
			vec2 moved = n.xy / n.z - on;
			on += moved * 0.5;
			smear(mx, my, moved, vec2(textureSize(u_mask, 0)));
		}
		vec2 inside = step(vec2(0.0), on) * step(on, vec2(1.0));
		float mask = textureGrad(u_mask, on, mx, my).a * inside.x * inside.y;
		shown *= u_masked > 1.5 ? 1.0 - mask : mask;
	}
	colour = picture * shown;
}`;

// A lens blur whose size follows the clip's own slope. Points on a spiral that
// covers a disc evenly; each reads a smaller copy so none falls between two.
const BLUR = `
uniform sampler2D u_picture;
uniform vec2 u_size;
uniform vec3 u_nearness;
uniform float u_focus;
uniform float u_blur;
const int POINTS = 56;
void main() {
	float nearness = dot(u_nearness, vec3(v_uv * u_size, 1.0));
	float radius = min(u_blur * abs(1.0 - u_focus * max(nearness, 0.0)) * 2.0, 90.0);
	if (radius < 0.6) { colour = texture(u_picture, v_uv); return; }
	float level = max(0.0, log2(radius * 2.2 / sqrt(float(POINTS))));
	vec4 sum = vec4(0.0);
	for (int i = 0; i < POINTS; i++) {
		float out_ = sqrt((float(i) + 0.5) / float(POINTS));
		float angle = float(i) * 2.39996323;
		vec2 at = v_uv + vec2(cos(angle), sin(angle)) * out_ * radius / u_size;
		vec2 inside = step(vec2(0.0), at) * step(at, vec2(1.0));
		sum += textureLod(u_picture, at, level) * inside.x * inside.y;
	}
	colour = sum / float(POINTS);
}`;

const SHARE = `
uniform sampler2D u_picture;
uniform float u_share;
void main() { colour = texture(u_picture, v_uv) * u_share; }`;

/** WebGL reads matrices column by column. */
const columns = (m: Matrix3): number[] => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** From the flat canvas to 0..1 across a layer. */
function toLayer({ centerX, centerY, width, height, rotationDegrees, flipX, flipY }: QuadTransformDescriptor): Matrix3 {
	const angle = (rotationDegrees * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const [w, h] = [(flipX ? -1 : 1) / Math.max(1e-6, width), (flipY ? -1 : 1) / Math.max(1e-6, height)];
	return [
		cos * w, sin * w, 0.5 - (cos * centerX + sin * centerY) * w,
		-sin * h, cos * h, 0.5 - (cos * centerY - sin * centerX) * h,
		0, 0, 1,
	];
}

const keyOf = (texture: TextureUploadDescriptor | undefined) =>
	!texture ? "" : texture.kind === "rendered" ? texture.contentHash : `${identityKey(texture.source)}:${texture.version ?? ""}`;

/** The engine has to draw these first: its blur and its soft masks aren't available here. */
const needsEngine = (layer: Layer) => layer.effectPassGroups.length > 0 || (layer.mask?.feather ?? 0) > 0;

/** A layer with its pictures on the graphics card. */
interface LoadedLayer {
	layer: Layer;
	picture: WebGLTexture;
	/** The same over white, for a picture without see-through parts of its own. */
	white: WebGLTexture | null;
	mask: WebGLTexture | null;
}

const MAX_PICTURES = 24;

export class SpaceStage {
	private kit = new GlKit({ maxUploads: MAX_PICTURES });
	private pictures = new Map<string, { canvas: OffscreenCanvas; key: string }>();

	/** False when this computer can't draw in perspective; clips then stay flat. */
	isReady(): boolean {
		return this.kit.start();
	}

	/** Adding up the steps of a movement takes finer numbers than a picture has. */
	canBlur(): boolean {
		return this.kit.start() && this.kit.hasFloat;
	}

	/** The textures the engine still needs for these clips. The rest is read here directly. */
	engineTextures(clips: readonly SpaceClip[]): Set<string> {
		const ids = new Set<string>();
		for (const layer of clips.flatMap(({ layers }) => layers).filter(needsEngine)) {
			ids.add(layer.textureId);
			if (layer.mask) ids.add(layer.mask.textureId);
		}
		return ids;
	}

	/** Changes whenever the filmed picture would. */
	key({ clips, camera, textures }: { clips: readonly SpaceClip[]; camera: Camera; textures: ReadonlyMap<string, TextureUploadDescriptor> }): string {
		const { width, height } = camera.canvas;
		const parts = clips.flatMap(({ layers, placement, trail }) => [
			placement.forward.join(","),
			...(trail ? [trail.map((back) => back?.map((value) => value.toPrecision(7)).join(",")).join(";")] : []),
			...layers.map((layer) => `${JSON.stringify(layer)}|${keyOf(textures.get(layer.textureId))}|${layer.mask ? keyOf(textures.get(layer.mask.textureId)) : ""}`),
		]);
		return `space:${width}x${height}:${camera.blur}:${camera.focusDistance}:${parts.join("||")}`;
	}

	/** Draws the clips in the order given. */
	film({ clips, camera, textures }: { clips: readonly SpaceClip[]; camera: Camera; textures: ReadonlyMap<string, TextureUploadDescriptor> }): OffscreenCanvas | null {
		const { kit } = this;
		if (!kit.start()) return null;
		const { width, height } = camera.canvas;
		kit.resize({ width, height });
		kit.clear(null);
		for (const { layers, placement, trail } of clips) {
			// Seen edge-on this very moment, a clip that turns still leaves a blur.
			const back = placement.back ?? trail?.find((step) => step !== null);
			if (!back) continue;
			const isBlurred = camera.blur > 0.05;
			const own = isBlurred ? kit.surface({ key: "own", width, height }) : null;
			if (own) kit.clear(own);
			const loaded = layers.flatMap((layer) => this.prepare({ layer, camera, textures }) ?? []);
			if (trail) this.sweep({ layers: loaded, trail, camera, to: own });
			else for (const layer of loaded) this.stamp({ layer, back, camera, to: own });
			if (!own) continue;
			kit.shrink(own);
			kit.draw({
				shader: BLUR,
				to: null,
				textures: { u_picture: own.texture },
				uniforms: {
					u_size: [width, height],
					u_nearness: [back[6], back[7], back[8]],
					u_focus: camera.focusDistance,
					u_blur: camera.blur,
				},
				isOver: true,
			});
		}
		return kit.canvas;
	}

	/** The average of everything the clip passes while the shutter is open. */
	private sweep({ layers, trail, camera, to }: { layers: readonly LoadedLayer[]; trail: MotionTrail; camera: Camera; to: Surface | null }): void {
		const { kit } = this;
		const { width, height } = camera.canvas;
		const sum = kit.surface({ key: "sum", width, height, format: "vectors" });
		kit.clear(sum);
		const share = 1 / (trail.length - 1);
		// Layers that lie over each other have to be put together before they are added up.
		const together = layers.length > 1 ? kit.surface({ key: "step", width, height }) : null;
		for (const [index, next] of trail.slice(1).entries()) {
			const back = trail[index];
			if (!back || !next) continue;
			if (!together) {
				for (const layer of layers) this.stamp({ layer, back, next, share, camera, to: sum });
				continue;
			}
			kit.clear(together);
			for (const layer of layers) this.stamp({ layer, back, next, camera, to: together });
			kit.draw({ shader: SHARE, to: sum, textures: { u_picture: together.texture }, uniforms: { u_share: share }, isAdded: true });
		}
		kit.draw({ shader: SHARE, to, textures: { u_picture: sum.texture }, uniforms: { u_share: 1 }, isOver: true });
	}

	private prepare({ layer, camera, textures }: { layer: Layer; camera: Camera; textures: ReadonlyMap<string, TextureUploadDescriptor> }): LoadedLayer | null {
		if (needsEngine(layer)) {
			return { layer, picture: this.flatten({ layer, camera, shade: 0 }), white: this.flatten({ layer, camera, shade: 1 }), mask: null };
		}
		const picture = this.load({ id: layer.textureId, textures });
		return picture && { layer, picture, white: null, mask: layer.mask ? this.load({ id: layer.mask.textureId, textures }) : null };
	}

	/** Draws a layer once: where it is, or smeared along one step of its way with its `share` of the light. */
	private stamp({
		layer: { layer, picture, white, mask },
		back,
		next,
		share,
		camera,
		to,
	}: {
		layer: LoadedLayer;
		back: Matrix3;
		next?: Matrix3;
		share?: number;
		camera: Camera;
		to: Surface | null;
	}): void {
		const { width, height } = camera.canvas;
		const toCanvas = (from: Matrix3) => multiply([1 / width, 0, 0, 0, 1 / height, 0, 0, 0, 1], from);
		const toPicture = (from: Matrix3) => (white ? toCanvas(from) : multiply(toLayer(layer.transform), from));
		this.kit.draw({
			shader: FILM,
			to,
			textures: { u_picture: picture, ...(white ? { u_white: white } : {}), ...(mask ? { u_mask: mask } : {}) },
			uniforms: {
				u_toPicture: columns(toPicture(back)),
				u_toCanvas: columns(toCanvas(back)),
				...(next ? { u_toPictureNext: columns(toPicture(next)), u_toCanvasNext: columns(toCanvas(next)) } : {}),
				u_moving: next ? 1 : 0,
				u_size: [width, height],
				u_opacity: Math.min(1, Math.max(0, layer.opacity)) * (share ?? 1),
				u_flat: white ? 1 : 0,
				u_masked: mask ? (layer.mask?.inverted ? 2 : 1) : 0,
			},
			isOver: share === undefined,
			isAdded: share !== undefined,
		});
	}

	/** The layer as the engine draws it on the flat canvas, over black or white. */
	private flatten({ layer, camera, shade }: { layer: Layer; camera: Camera; shade: 0 | 1 }): WebGLTexture {
		const { width, height } = camera.canvas;
		renderFrame({ width, height, clear: { color: [shade, shade, shade, 1] }, items: [{ ...layer, opacity: 1, blendMode: "normal" }] });
		return this.kit.upload({ key: `flat:${layer.textureId}:${shade}`, source: getCompositorCanvas(), version: {}, hasSmaller: true });
	}

	private load({ id, textures }: { id: string; textures: ReadonlyMap<string, TextureUploadDescriptor> }): WebGLTexture | null {
		const texture = textures.get(id);
		if (!texture) return null;
		const source = texture.kind === "external" ? texture.source : this.paint(texture);
		return this.kit.upload({ key: id, source: source as TexImageSource, version: `${keyOf(texture)}:${texture.width}x${texture.height}`, hasSmaller: true });
	}

	private paint(texture: Extract<TextureUploadDescriptor, { kind: "rendered" }>): OffscreenCanvas {
		const { id, contentHash: key, width, height, draw } = texture;
		const known = this.pictures.get(id);
		this.pictures.delete(id);
		if (known && known.key === key && known.canvas.width === width && known.canvas.height === height) {
			this.pictures.set(id, known);
			return known.canvas;
		}
		const canvas = known?.canvas ?? new OffscreenCanvas(width, height);
		// Setting the size clears the canvas too.
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext("2d");
		if (context) draw(context);
		this.pictures.set(id, { canvas, key });
		for (const oldest of this.pictures.keys()) {
			if (this.pictures.size <= MAX_PICTURES) break;
			this.pictures.delete(oldest);
		}
		return canvas;
	}
}

export const spaceStage = new SpaceStage();
