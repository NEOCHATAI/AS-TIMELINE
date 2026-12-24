// One place that knows what to do with any file someone brings in. Pictures, video
// and sound go back to the caller, who knows where they belong; everything else
// (effects, looks, fonts, subtitles, animations, other editors' timelines) is
// put where it goes.

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import { useExchangeStore } from "@/interchange/exchange-store";
import type { MediaAsset } from "./types";

const MEDIA = new Set(
	"mp4 m4v mov webm mkv avi mpg mpeg ts mts m2ts 3gp ogv mp3 wav ogg oga opus m4a aac flac aif aiff wma png jpg jpeg webp gif svg avif bmp heic tif tiff".split(" "),
);
const SUBTITLES = new Set(["srt", "vtt", "ass", "ssa"]);
const FONTS = new Set(["ttf", "otf", "woff", "woff2"]);
const TIMELINES = new Set(["otio", "otioz", "xml", "fcpxml", "edl", "astimeline"]);
const ANIMATIONS = new Set(["json", "lottie"]);
const CAMERA_RAW = new Set(["braw", "r3d", "mxf", "ari", "arx", "crm", "dng"]);

/** For file pickers. */
export const IMPORT_ACCEPT = [
	"image/*,video/*,audio/*",
	...[...SUBTITLES, ...FONTS, ...TIMELINES, ...ANIMATIONS].map((type) => `.${type}`),
	".cube,.3dl,.look,.dat,.csp,.fs,.isf,.glsl,.frag,.dctl,.zip",
].join(",");

export const fileType = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();

const isMedia = (file: File) => MEDIA.has(fileType(file.name)) || /^(?:image|video|audio)\//.test(file.type);

export interface SpecialImport {
	/** Pictures, video and sound still to be added. */
	media: File[];
	effects: Array<{ type: string; kind: "effect" | "transition"; name: string }>;
	fonts: string[];
	captions: number;
	animations: string[];
	/** Handed to the window for other editors' timelines. */
	timelines: number;
	failed: Array<{ name: string; reason: string }>;
	notes: string[];
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "it couldn't be read");

/** Everything except media is taken care of. Shows nothing; see `importWithMessages`. */
export async function importSpecialFiles({
	editor,
	files,
	depth = 0,
}: {
	editor: EditorCore;
	files: readonly File[];
	depth?: number;
}): Promise<SpecialImport> {
	const result: SpecialImport = { media: [], effects: [], fonts: [], captions: 0, animations: [], timelines: 0, failed: [], notes: [] };
	const packs: File[] = [];
	const fonts: File[] = [];
	const timelines: File[] = [];
	const animations: File[] = [];
	const subtitles: File[] = [];
	for (const file of files) {
		const type = fileType(file.name);
		if (isMedia(file)) result.media.push(file);
		else if (SUBTITLES.has(type)) subtitles.push(file);
		else if (FONTS.has(type)) fonts.push(file);
		else if (TIMELINES.has(type)) timelines.push(file);
		else if (ANIMATIONS.has(type)) animations.push(file);
		else if (CAMERA_RAW.has(type)) result.failed.push({ name: file.name, reason: "camera raw can't be read here. Convert it to MP4 or MOV first" });
		else packs.push(file);
	}

	if (timelines.length > 0) {
		// The media next to a timeline belongs to it: they are matched up in that window.
		useExchangeStore.getState().show({ mode: "import", files: [...timelines, ...result.media] });
		result.timelines = timelines.length;
		result.media = [];
	}

	if (packs.length > 0) {
		const { importPackFiles } = await import("@/packs");
		const { installed, failed, other } = await importPackFiles(packs);
		result.effects.push(...installed);
		result.failed.push(...failed);
		// A zip can hold fonts, media and subtitles besides effects. Zips inside zips stop here.
		const inside = other.filter((file) => !packs.includes(file));
		if (inside.length > 0 && depth === 0) {
			const nested = await importSpecialFiles({ editor, files: inside, depth: 1 });
			result.media.push(...nested.media);
			result.effects.push(...nested.effects);
			result.fonts.push(...nested.fonts);
			result.captions += nested.captions;
			result.animations.push(...nested.animations);
			result.timelines += nested.timelines;
			result.failed.push(...nested.failed);
			result.notes.push(...nested.notes);
		}
		for (const file of other) {
			if (packs.includes(file)) result.failed.push({ name: file.name, reason: "this kind of file isn't supported" });
		}
	}

	if (fonts.length > 0) {
		const { installFonts } = await import("@/fonts/my-fonts");
		const added = await installFonts(fonts);
		result.fonts.push(...added.families);
		result.failed.push(...added.failed);
	}

	if (subtitles.length > 0) {
		const [{ parseSubtitleFile }, { insertCaptionChunksAsTextTrack }] = await Promise.all([
			import("@/subtitles/parse"),
			import("@/subtitles/insert"),
		]);
		for (const file of subtitles) {
			try {
				if (fileType(file.name) === "vtt") {
					const [{ importTimeline }, { applyImport }] = await Promise.all([import("@/interchange"), import("@/interchange/app/import-project")]);
					const imported = await importTimeline({ files: [file] });
					result.captions += (await applyImport({ imported })).clips;
					result.notes.push(...imported.warnings);
					continue;
				}
				const { captions, warnings } = parseSubtitleFile({
					// SubStation Alpha's older ending holds the same format.
					fileName: file.name.replace(/\.ssa$/i, ".ass"),
					input: await file.text(),
				});
				if (captions.length === 0) throw new Error("there are no subtitles in it");
				insertCaptionChunksAsTextTrack({ editor, captions });
				result.captions += captions.length;
				result.notes.push(...warnings);
			} catch (error) {
				result.failed.push({ name: file.name, reason: reasonOf(error) });
			}
		}
	}

	if (animations.length > 0) {
		const { insertLottie } = await import("@/lottie/insert");
		for (const file of animations) {
			try {
				const { warnings } = await insertLottie({ editor, file });
				result.animations.push(file.name);
				result.notes.push(...warnings);
			} catch (error) {
				console.warn("Animation not added", file.name, error);
				result.failed.push({ name: file.name, reason: reasonOf(error) });
			}
		}
	}
	return result;
}

/** "3 effects, 1 font" */
function describe({ effects, fonts, captions, animations }: SpecialImport): string {
	const count = (kind: "effect" | "transition") => effects.filter((item) => item.kind === kind).length;
	return [
		count("effect") > 0 && plural(count("effect"), "effect"),
		count("transition") > 0 && plural(count("transition"), "transition"),
		fonts.length > 0 && (fonts.length === 1 ? `the font ${fonts[0]}` : `${fonts.length} fonts`),
		captions > 0 && plural(captions, "subtitle"),
		animations.length > 0 && plural(animations.length, "animation"),
	]
		.filter(Boolean)
		.join(", ");
}

/** Same as `importSpecialFiles`, telling the person what happened. Returns the media left to add. */
export async function importWithMessages({ editor, files }: { editor: EditorCore; files: readonly File[] }): Promise<File[]> {
	if (files.every(isMedia)) return [...files];
	const progress = toast.loading("Reading files…");
	try {
		const result = await importSpecialFiles({ editor, files });
		const added = describe(result);
		if (added) toast.success(`Added ${added}`, { description: result.notes.slice(0, 3).join("\n") || undefined });
		if (result.failed.length > 0) {
			toast.error(result.failed.length === 1 ? `${result.failed[0].name} wasn't added` : `${result.failed.length} files weren't added`, {
				description: result.failed
					.slice(0, 4)
					.map(({ name, reason }) => (result.failed.length === 1 ? `${reason[0].toUpperCase()}${reason.slice(1)}` : `${name}: ${reason}`))
					.join("\n"),
				duration: 9000,
			});
		}
		return result.media;
	} finally {
		toast.dismiss(progress);
	}
}

/** Adds media to the project, with its own progress message. */
export async function addMediaFiles({
	editor,
	files,
	onProgress,
}: {
	editor: EditorCore;
	files: File[];
	onProgress?: (percent: number) => void;
}): Promise<MediaAsset[]> {
	if (files.length === 0) return [];
	const [{ processMediaAssets }, { showMediaUploadToast }] = await Promise.all([import("./processing"), import("./upload-toast")]);
	const projectId = editor.project.getActive().metadata.id;
	const added: MediaAsset[] = [];
	await showMediaUploadToast({
		filesCount: files.length,
		promise: async () => {
			const assets = await processMediaAssets({ files, onProgress: ({ progress }) => onProgress?.(progress) });
			for (const asset of assets) {
				const stored = await editor.media.addMediaAsset({ projectId, asset });
				if (stored) added.push(stored);
			}
			return { uploadedCount: added.length, assetNames: added.map(({ name }) => name) };
		},
	});
	return added;
}
