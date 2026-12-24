// Ready-made edits for the panel and for agents.

import { TracksSnapshotCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { packsReady } from "@/packs";
import { prepareTitle, withTexts } from "@/titles/insert";
import { getTitleTemplate } from "@/titles/templates";
import type { TitleClip } from "@/titles/types";
import { type MediaTime, mediaTimeToSeconds } from "@/wasm";
import { buildTemplateTracks } from "./build";
import { DESIGNS, getDesign } from "./designs";
import { layoutDesign } from "./layout";
import { layoutSaved } from "./saved/layout";
import { type OwnTemplate, ownTemplates } from "./saved/store";
import { type CanvasSize, type Plan, type PlanTitle, TemplateError, type TemplateMedia } from "./types";

/** The note that beat detection writes on its markers. */
const BEAT = "Beat";

export interface TemplateInfo {
	id: string;
	name: string;
	category: string;
	about: string;
	/** How many photos or videos it looks best with. Any other number works too. */
	slots: number;
	/** Saved or imported by the person. */
	isOwn: boolean;
}

/** Everything that can be passed to `applyTemplate`, the person's own first. */
export function listTemplates({ own = ownTemplates() }: { own?: readonly OwnTemplate[] } = {}): TemplateInfo[] {
	return [
		...own.map(({ id, file }) => ({ id, name: file.name, category: "My templates", about: "Saved from a timeline.", slots: file.slots.length, isOwn: true })),
		...DESIGNS.map(({ id, name, category, about, slots }) => ({ id, name, category, about, slots, isOwn: false })),
	];
}

export function planFor({ templateId, media, canvas, beats }: { templateId: string; media: readonly TemplateMedia[]; canvas: CanvasSize; beats: readonly number[] }): Plan {
	const own = ownTemplates().find(({ id }) => id === templateId);
	if (own) return layoutSaved({ file: own.file, media, canvas, beats });
	const design = getDesign(templateId);
	if (!design) throw new TemplateError(`There is no template called "${templateId}".`);
	return layoutDesign({ design, media, canvas, beats });
}

export async function layoutTitles({ titles, canvas }: { titles: readonly PlanTitle[]; canvas: CanvasSize }): Promise<TitleClip[]> {
	const laidOut = await Promise.all(
		titles.map(async ({ template: wanted, texts, start, seconds }) => {
			const template = typeof wanted === "string" ? getTitleTemplate(wanted) : wanted;
			if (!template) return [];
			const clips = await prepareTitle({ template: { ...withTexts({ template, texts }), seconds }, canvas });
			return clips.map((clip) => ({ ...clip, start: clip.start + start }));
		}),
	);
	return laidOut.flat();
}

export interface AppliedTemplate {
	/** Everything that was added. */
	elements: Array<{ trackId: string; elementId: string }>;
	seconds: number;
}

/**
 * Makes a finished edit of the given photos and videos as one undo step. A song
 * among them goes under it. The project keeps its size; nothing that is already
 * on the timeline is moved.
 */
export async function applyTemplate({
	editor,
	templateId,
	mediaIds,
	startTime = editor.playback.getCurrentTime(),
}: {
	editor: EditorCore;
	templateId: string;
	/** In the order they should appear. */
	mediaIds: readonly string[];
	startTime?: MediaTime;
}): Promise<AppliedTemplate> {
	const assets = mediaIds.map((id) => {
		const asset = editor.media.getAssets().find((candidate) => candidate.id === id);
		if (!asset) throw new TemplateError(`There is no media with the id "${id}" in this project.`);
		return asset;
	});
	const media = assets.flatMap(({ id, name, type, width, height, duration }): TemplateMedia[] =>
		type === "audio" ? [] : [{ id, type, name, width, height, seconds: type === "video" ? duration : undefined }],
	);
	const song = assets.find(({ type }) => type === "audio");
	const project = editor.project.getActive();
	const { canvasSize: canvas, fps } = project.settings;
	const scene = editor.scenes.getActiveScene();
	const beats = scene.bookmarks
		.filter(({ note, time }) => note === BEAT && time > startTime)
		.map(({ time }) => mediaTimeToSeconds({ time }) - mediaTimeToSeconds({ time: startTime }))
		.sort((a, b) => a - b);

	const plan = planFor({ templateId, media, canvas, beats });
	// Effects and transitions of installed packs must be known before they are used.
	const [titleClips] = await Promise.all([layoutTitles({ titles: plan.titles, canvas }), packsReady()]);
	// Loading fonts takes a moment, in which another project may have been opened.
	if (editor.project.getActiveOrNull()?.metadata.id !== project.metadata.id || editor.scenes.getActiveScene().id !== scene.id) throw new TemplateError("The timeline was closed before the edit was ready.");

	const before = editor.scenes.getActiveScene().tracks;
	const { tracks, elements } = buildTemplateTracks({
		plan,
		titleClips,
		music: song?.duration ? { id: song.id, name: song.name, seconds: song.duration } : undefined,
		tracks: before,
		startTime,
		fps,
	});
	editor.command.execute({ command: new TracksSnapshotCommand({ before, after: tracks }), ripple: false });
	return { elements, seconds: plan.seconds };
}
