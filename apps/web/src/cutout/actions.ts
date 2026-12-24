// Cutting a clip out of its background, as the panel and the AI agent use it.

import { BatchCommand, UpdateElementsCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { currentClip, shownStretch } from "@/follow/actions";
import { processMediaAssets } from "@/media/processing";
import type { MediaAsset } from "@/media/types";
import { footageLength } from "@/retime";
import { drawCut } from "@/services/renderer/picture/cut";
import { pictureKit as kit } from "@/services/renderer/picture/shared-kit";
import type { ImageElement, TimelineElement, VideoElement } from "@/timeline";
import { generateUUID } from "@/utils/id";
import { TICKS_PER_SECOND } from "@/wasm";
import { missingStretches, type Stretch } from "./coverage";
import { type CutoutProgress, runCutout } from "./run";
import { type ClipCutout, type CutoutModelId, DEFAULT_CUTOUT, type MatteFile } from "./types";

interface Running {
	signal?: AbortSignal;
	onProgress?: (progress: CutoutProgress) => void;
}

/** Cut a little past both ends, so small trims don't need another go. */
const HANDLE_SECONDS = 0.5;
const MOST_PIXELS = 4096;

const NONE: MatteFile[] = [];

function mediaOf({ editor, clip }: { editor: EditorCore; clip: VideoElement | ImageElement }): MediaAsset {
	const asset = editor.media.getAssets().find(({ id }) => id === clip.mediaId);
	if (asset?.nested) throw new Error("Open the compound clip and cut out a clip inside it.");
	if (!asset?.file || asset.type !== clip.type) throw new Error("This clip's file is missing.");
	return asset;
}

/** The parts of the file this clip shows that haven't been cut out yet. */
export function uncutParts({ clip, mattes = NONE, model }: { clip: VideoElement; mattes?: readonly MatteFile[]; model: CutoutModelId }): Stretch[] {
	const { from, to } = shownStretch(clip);
	return missingStretches({ mattes, model, wanted: { from, to: Math.min(to, footageLength(clip) / TICKS_PER_SECOND) } });
}

export async function cutOutClip({
	editor,
	clip,
	model,
	signal,
	onProgress,
}: { editor: EditorCore; clip: VideoElement; model: CutoutModelId } & Running): Promise<ClipCutout> {
	const { file, mattes = NONE } = mediaOf({ editor, clip });
	if (uncutParts({ clip, mattes, model }).length > 0) {
		const { from, to } = shownStretch(clip);
		const wanted = { from: Math.max(0, from - HANDLE_SECONDS), to: Math.min(footageLength(clip) / TICKS_PER_SECOND, to + HANDLE_SECONDS) };
		const parts = missingStretches({ mattes, model, wanted });
		const total = parts.reduce((sum, part) => sum + part.to - part.from, 0);
		let done = 0;
		for (const part of parts) {
			const length = part.to - part.from;
			const cut = await runCutout<"video">({
				request: { type: "video", model, file, ...part },
				signal,
				onProgress: ({ stage, share }) => onProgress?.({ stage, share: stage === "work" ? (done + share * length) / total : share }),
			});
			done += length;
			const id = `cutout-${generateUUID()}`;
			await editor.media.addMatte({ mediaId: clip.mediaId, matte: { id, model, from: cut.from, to: cut.to, file: new File([cut.buffer], `${id}.mp4`, { type: "video/mp4" }) } });
		}
	}
	const { trackId, clip: now } = currentClip({ editor, clipId: clip.id });
	const cutout = { ...DEFAULT_CUTOUT, ...(now.type === "video" && now.cutout), model };
	setCutout({ editor, trackId, clipId: clip.id, cutout });
	return cutout;
}

/** Without a cut-out the background is back. What was found stays with the file, so turning it on again is instant. */
export function setCutout({ editor, trackId, clipId, cutout }: { editor: EditorCore; trackId: string; clipId: string; cutout: ClipCutout | undefined }): void {
	const patch: Partial<TimelineElement> = { cutout };
	editor.timeline.updateElements({ updates: [{ trackId, elementId: clipId, patch }] });
}

/** A photo gets a new picture with the background gone, which takes its place on the timeline. */
export async function cutOutPicture({
	editor,
	clip,
	model,
	signal,
	onProgress,
}: { editor: EditorCore; clip: ImageElement; model: CutoutModelId } & Running): Promise<MediaAsset> {
	const { file, name } = mediaOf({ editor, clip });
	const projectId = editor.project.getActive().metadata.id;
	const full = await createImageBitmap(file).catch(() => {
		throw new Error("This picture can't be cut out. Save it as a PNG or JPEG first.");
	});
	const scale = Math.min(1, MOST_PIXELS / Math.max(full.width, full.height));
	const width = Math.max(1, Math.round(full.width * scale));
	const height = Math.max(1, Math.round(full.height * scale));
	const picture = new OffscreenCanvas(width, height);
	const context = picture.getContext("2d");
	if (!context) throw new Error("No drawing surface.");
	context.imageSmoothingQuality = "high";
	context.drawImage(full, 0, 0, width, height);
	full.close();

	const seen = await createImageBitmap(picture);
	const { matte } = await runCutout<"picture">({ request: { type: "picture", model, picture: seen }, transfer: [seen], signal, onProgress });
	// Nothing may wait in here: the graphics canvas is shared with the preview.
	const version = generateUUID();
	const cells = { width: matte.width, height: matte.height };
	let isDrawn = kit.start();
	if (isDrawn) {
		kit.resize({ width, height });
		isDrawn = drawCut({
			kit,
			picture: kit.upload({ key: "cut-picture", source: picture, version }),
			matte: kit.upload({ key: "cut-matte", source: matte, version }),
			next: null,
			mix: 0,
			cells,
			look: { ...DEFAULT_CUTOUT, soften: 0 },
			to: null,
		});
	}
	if (!isDrawn) throw new Error("The graphics card couldn't cut this picture out.");
	context.globalCompositeOperation = "copy";
	context.drawImage(kit.canvas, 0, 0);
	matte.close();

	const png = await picture.convertToBlob({ type: "image/png" });
	const base = name.replace(/\.[^.]+$/, "");
	const [processed] = await processMediaAssets({ files: [new File([png], `${base} (cut out).png`, { type: "image/png" })] });
	if (!processed) throw new Error("The new picture couldn't be read.");
	if (editor.project.getActiveOrNull()?.metadata.id !== projectId) throw new Error("The project was closed before the picture was ready.");
	currentClip({ editor, clipId: clip.id });
	const asset = await editor.media.addMediaAsset({ projectId, asset: processed });
	if (!asset) throw new Error("There was no room to store the new picture.");
	const { trackId } = currentClip({ editor, clipId: clip.id });
	const patch: Partial<TimelineElement> = { mediaId: asset.id, name: asset.name };
	editor.command.execute({ command: new BatchCommand([new UpdateElementsCommand({ updates: [{ trackId, elementId: clip.id, patch }] })]) });
	return asset;
}
