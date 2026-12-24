// The picture a video clip hands to the compositor: the right frame of its
// file, plus whatever has to happen to a frame before it is placed on screen.

import { getEffectiveRateAt, toFileTime, type Footage } from "@/retime";
import { matteAt } from "@/cutout/coverage";
import type { ClipCutout, MatteFile } from "@/cutout/types";
import { videoCache } from "@/services/video-cache/service";
import type { FrameReading } from "@/services/video-cache/frame-reader";
import type { ClipStabilizer, SlowMotion } from "@/timeline/types";
import { correctionAt } from "@/tracking/stabilize";
import { TICKS_PER_SECOND } from "@/wasm";
import { drawCut } from "./cut";
import type { Surface } from "./gl-kit";
import { drawInBetween } from "./in-between";
import { pictureKit as kit } from "./shared-kit";
import { drawSteady } from "./steady";

export interface ClipFootage extends Footage {
	/** The clip, so clips cut from one file don't take each other's frames. */
	owner: string;
	mediaId: string;
	file: File;
	isPreview?: boolean;
	stabilizer?: ClipStabilizer;
	cutout?: ClipCutout;
	/** The cut-outs of the file. */
	mattes?: readonly MatteFile[];
}

export interface ClipPicture {
	source: HTMLCanvasElement | OffscreenCanvas;
	/** Changes when what `source` shows does. */
	version: number;
	width: number;
	height: number;
	/** The moment of the file it shows, in seconds. */
	shownAt?: number;
}

interface Output {
	canvas: OffscreenCanvas;
	/** What is drawn on it. */
	shows: string;
	version: number;
	pass: number;
}

/** Closer to a filmed frame than this share of a frame, that frame is shown. */
const ON_FRAME = 0.02;
/** Seconds. A cut-out's film rounds its times a little differently. */
const MATTE_SLACK = 0.002;
const KEEP_PASSES = 40;

const outputs = new Map<string, Output>();
let versions = 0;

/** `played` is ticks of footage from the start of what the clip was cut from. */
export async function clipPicture({
	clip,
	played,
	pass,
}: {
	clip: ClipFootage;
	played: number;
	pass: number;
}): Promise<ClipPicture | null> {
	const { retime, isPreview } = clip;
	const isBackwards = retime?.reverse === true;
	const smooth = retime?.smooth ?? "off";
	// The moment a frame ends belongs to the next one, except when played backwards.
	const time = Math.max(0, toFileTime({ footage: clip, played }) - (isBackwards ? 1 : 0)) / TICKS_PER_SECOND;
	const reading = await videoCache.getFrames({
		mediaId: clip.mediaId,
		file: clip.file,
		time,
		owner: `${isPreview ? "preview" : "export"}:${clip.owner}`,
		pass,
		isBackwards,
		isPreview,
		wantsNext: smooth !== "off",
	});
	if (!reading) return null;
	const { frame } = reading;
	const { width, height } = frame.canvas;
	const share = smooth === "off" ? 0 : shareOfFrame(reading, time);
	const mix = reading.next && share > ON_FRAME ? share : 0;
	const shownAt = mix > 0 && reading.next ? frame.timestamp + mix * (reading.next.timestamp - frame.timestamp) : frame.timestamp;
	const filmed = { source: frame.canvas, version: frame.timestamp, width, height, shownAt };
	const { stabilizer } = clip;
	const cut = await readCut({ clip, time: frame.timestamp, wantsNext: mix > 0, pass });
	if (mix === 0 && !stabilizer && !cut) return filmed;

	/** What happens to the frame, in order. Each takes the picture the one before it made. */
	const steps: ((picture: WebGLTexture, to: Surface | null) => boolean)[] = [];
	if (mix > 0) steps.push((_, to) => inBetween({ mediaId: clip.mediaId, reading, mix, mode: smooth === "flow" ? "flow" : "blend", to }));
	if (cut) {
		const { matte, look, film } = cut;
		const load = ({ canvas, timestamp }: FrameReading["frame"], key: string) => kit.upload({ key, source: canvas, version: `${timestamp}:${matte.id}` });
		steps.push((picture, to) =>
			drawCut({
				kit,
				picture,
				matte: load(film.frame, "matte"),
				next: mix > 0 && film.next ? load(film.next, "matte-next") : null,
				mix,
				cells: film.frame.canvas,
				look,
				to,
			}),
		);
	}
	if (stabilizer) {
		const correction = correctionAt({ stabilization: stabilizer.solved, time: shownAt });
		steps.push((picture, to) => drawSteady({ kit, picture, width, height, correction, to }));
	}
	const made = processed({
		clip,
		pass,
		width,
		height,
		shows: `${clip.mediaId}:${frame.timestamp}:${mix.toFixed(4)}:${smooth}:${stabilizer ? idOf(stabilizer.solved) : ""}:${cut?.shows ?? ""}`,
		draw: () => {
			let picture = kit.upload({ key: "before", source: frame.canvas, version: `${frame.timestamp}:${clip.mediaId}` });
			for (const [index, step] of steps.entries()) {
				const to = index < steps.length - 1 ? kit.surface({ key: `step-${index}`, width, height }) : null;
				if (!step(picture, to)) return false;
				if (to) picture = to.texture;
			}
			return true;
		},
	});
	return made ? { ...made, shownAt } : filmed;
}

/** The cut-out for a frame. Null where the clip has none, or shows footage that wasn't cut out. */
async function readCut({ clip, time, wantsNext, pass }: { clip: ClipFootage; time: number; wantsNext: boolean; pass: number }) {
	const { cutout: look, mattes = [], isPreview, retime } = clip;
	const matte = look && matteAt({ mattes, model: look.model, time });
	if (!matte) return null;
	const film = await videoCache.getFrames({
		mediaId: `${clip.mediaId}.${matte.id}`,
		file: matte.file,
		time: Math.max(0, time - matte.from) + MATTE_SLACK,
		owner: `${isPreview ? "preview" : "export"}:${clip.owner}`,
		pass,
		isBackwards: retime?.reverse === true,
		isPreview,
		wantsNext,
	});
	if (!film) return null;
	return { matte, look, film, shows: `${matte.id}:${film.frame.timestamp}:${look.grow}:${look.soften}:${look.isInverted}` };
}

const ids = new WeakMap<object, number>();
let lastId = 0;

/** A short name for something that is replaced, never changed. */
function idOf(value: object): number {
	const known = ids.get(value) ?? ++lastId;
	ids.set(value, known);
	return known;
}

/** How far a time is from a frame towards the next, 0 to 1. */
function shareOfFrame({ frame, next }: FrameReading, time: number): number {
	if (!next || next.timestamp <= frame.timestamp) return 0;
	const mix = (time - frame.timestamp) / (next.timestamp - frame.timestamp);
	return mix >= 1 - ON_FRAME ? 1 : Math.max(0, mix);
}

function inBetween({
	mediaId,
	reading: { frame, next },
	mix,
	mode,
	to,
}: {
	mediaId: string;
	reading: FrameReading;
	mix: number;
	mode: Exclude<SlowMotion, "off">;
	to: Surface | null;
}): boolean {
	if (!next) return false;
	const { width, height } = frame.canvas;
	const load = ({ canvas, timestamp }: FrameReading["frame"], key: string) =>
		kit.upload({ key, source: canvas, version: `${timestamp}:${mediaId}` });
	return drawInBetween({ kit, before: load(frame, "before"), after: load(next, "after"), width, height, mix, mode, to });
}

/** Runs the graphics card's part and keeps the result, one canvas per clip. */
function processed({
	clip,
	pass,
	width,
	height,
	shows,
	draw,
}: {
	clip: ClipFootage;
	pass: number;
	width: number;
	height: number;
	shows: string;
	draw: () => boolean;
}): ClipPicture | null {
	const key = `${clip.isPreview ? "preview" : "export"}:${clip.owner}`;
	const known = outputs.get(key);
	const output = known ?? { canvas: new OffscreenCanvas(width, height), shows: "", version: 0, pass };
	output.pass = pass;
	outputs.set(key, output);
	for (const [other, { pass: last }] of outputs) if (pass - last > KEEP_PASSES) outputs.delete(other);
	const { canvas } = output;
	if (output.shows !== shows || canvas.width !== width || canvas.height !== height) {
		if (!kit.start()) return null;
		kit.resize({ width, height });
		if (!draw()) return null;
		if (canvas.width !== width) canvas.width = width;
		if (canvas.height !== height) canvas.height = height;
		const context = canvas.getContext("2d");
		if (!context) return null;
		context.globalCompositeOperation = "copy";
		context.drawImage(kit.canvas, 0, 0);
		output.shows = shows;
		output.version = ++versions;
	}
	return { source: canvas, version: output.version, width, height };
}
