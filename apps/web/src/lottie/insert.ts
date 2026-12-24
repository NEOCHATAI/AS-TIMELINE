// Turns a .json or .lottie file into a clip.

import type { EditorCore } from "@/core";
import { InsertElementCommand } from "@/commands/timeline";
import { LOTTIE_GRAPHIC_ID } from "@/graphics/definitions/lottie";
import { openZip } from "@/packs/zip";
import { fingerprint } from "@/packs/glsl";
import { buildGraphicElement } from "@/timeline/element-utils";
import { type MediaTime, mediaTimeFromSeconds } from "@/wasm";
import { inspectLottie } from "./player";

const MAX_BYTES = 6 * 1024 * 1024;
const MIN_SECONDS = 1;

const extension = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };

function toBase64(bytes: Uint8Array): string {
	let text = "";
	for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	return btoa(text);
}

interface LottieFile {
	v?: string;
	w?: number;
	h?: number;
	layers?: unknown[];
	nm?: string;
	assets?: Array<{ p?: string; u?: string; e?: number }>;
}

/** Does this JSON look like an animation rather than any other data? */
export function looksLikeLottie(text: string): boolean {
	return /"layers"\s*:/.test(text) && /"(?:ip|op|fr)"\s*:/.test(text);
}

async function readDotLottie(file: File): Promise<LottieFile> {
	const entries = await openZip(file);
	const animation = entries.filter(({ path }) => /^(?:animations|a)\/[^/]+\.json$/i.test(path)).sort((a, b) => a.path.localeCompare(b.path))[0];
	if (!animation) throw new Error("there is no animation in it");
	if (animation.size > MAX_BYTES) throw new Error("it is too big (the limit is 6 MB)");
	const parsed = JSON.parse(new TextDecoder().decode(await animation.read())) as LottieFile;
	const images = new Map(entries.filter(({ path }) => /^(?:images|i)\//i.test(path)).map((entry) => [entry.path.slice(entry.path.lastIndexOf("/") + 1), entry]));
	for (const asset of parsed.assets ?? []) {
		const image = asset.p ? images.get(asset.p) : undefined;
		if (!image || !asset.p) continue;
		asset.p = `data:${IMAGE_TYPES[extension(asset.p)] ?? "image/png"};base64,${toBase64(await image.read())}`;
		asset.u = "";
		asset.e = 1;
	}
	return parsed;
}

/** Pictures kept next to the file can't be found, and web addresses are never contacted. */
function dropOutsidePictures(animation: LottieFile): number {
	let dropped = 0;
	for (const asset of animation.assets ?? []) {
		if (typeof asset.p !== "string" || asset.p.startsWith("data:")) continue;
		asset.p = "";
		asset.u = "";
		dropped++;
	}
	return dropped;
}

export interface InsertedLottie {
	elementId: string;
	warnings: string[];
}

export async function insertLottie({
	editor,
	file,
	startTime = editor.playback.getCurrentTime(),
}: {
	editor: EditorCore;
	file: File;
	startTime?: MediaTime;
}): Promise<InsertedLottie> {
	if (file.size > MAX_BYTES) throw new Error("it is too big (the limit is 6 MB)");
	let animation: LottieFile;
	if (extension(file.name) === "lottie") animation = await readDotLottie(file);
	else {
		const text = await file.text();
		if (!looksLikeLottie(text)) throw new Error("it isn't a Lottie animation");
		animation = JSON.parse(text) as LottieFile;
	}
	const dropped = dropOutsidePictures(animation);
	const data = JSON.stringify(animation);
	if (data.length > MAX_BYTES * 1.4) throw new Error("it is too big with its pictures inside");
	const key = fingerprint(data);
	const info = await inspectLottie({ key, data });

	const { canvasSize } = editor.project.getActive().settings;
	const fit = Math.min(canvasSize.width / info.width, canvasSize.height / info.height);
	const short = Math.min(canvasSize.width, canvasSize.height);
	const element = buildGraphicElement({
		definitionId: LOTTIE_GRAPHIC_ID,
		name: animation.nm?.trim().slice(0, 60) || file.name.replace(/\.[^.]+$/, ""),
		startTime,
		params: {
			"lottie.key": key,
			"lottie.data": data,
			"lottie.frames": info.totalFrames,
			"lottie.seconds": info.seconds,
			"transform.scaleX": (info.width * fit) / short,
			"transform.scaleY": (info.height * fit) / short,
		},
	});
	element.duration = mediaTimeFromSeconds({ seconds: Math.max(MIN_SECONDS, info.seconds) });
	const command = new InsertElementCommand({ element, placement: { mode: "auto" } });
	editor.command.execute({ command });
	return {
		elementId: command.getElementId(),
		warnings: dropped > 0 ? [`${dropped} picture${dropped === 1 ? "" : "s"} in ${file.name} ${dropped === 1 ? "is" : "are"} missing: export it with images included.`] : [],
	};
}
