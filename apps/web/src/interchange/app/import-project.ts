import { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import type { MediaAsset } from "@/media/types";
import { storageService } from "@/services/storage/service";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import type { SceneTracks, TimelineElement, TScene } from "@/timeline";
import { buildDefaultScene } from "@/timeline/scenes";
import { getSourceSpanAtClipTime } from "@/retime";
import { generateUUID } from "@/utils/id";
import type { MediaTime } from "@/wasm";
import type { LinkedMedia, OfflineMedia } from "../build-scene";
import { placeTimeline, type ImportedTimeline } from "../import";
import { fileStem } from "../paths";
import { candidateFromFile, relinkMedia, type MatchedBy, type RelinkCandidate } from "../relink";
import { rateToFloat, secondsToTicks, ticksToSeconds } from "../time";
import type { ExchangeMedia } from "../types";
import { elementDefaults } from "./defaults";
import { findOffline, readOffline, rememberOffline } from "./offline-media";
import { PlaceTimelineCommand } from "./place-timeline-command";

export interface FoundMedia {
	media: ExchangeMedia;
	/** Null while nothing matches. */
	match: { name: string; by: MatchedBy; asset?: MediaAsset; file?: File } | null;
}

const candidateFromAsset = ({ id, name, type, duration }: MediaAsset): RelinkCandidate => ({
	id,
	name,
	kind: type,
	duration: duration ? secondsToTicks(duration) : undefined,
});

/** Looks for each file among the project's media and the files picked so far. */
export function findMedia({ media, files }: { media: ExchangeMedia[]; files: File[] }): FoundMedia[] {
	const assets = EditorCore.getInstance()
		.media.getAssets()
		.filter(({ ephemeral }) => !ephemeral);
	const picked = files.map((file, index) => ({ file, id: `file:${index}` }));
	const { matched } = relinkMedia({
		media,
		// Project media first: linking to it copies nothing.
		candidates: [...assets.map(candidateFromAsset), ...picked.map(candidateFromFile)],
	});
	const matches = new Map(matched.map((match) => [match.mediaId, match]));
	return media.map((item) => {
		const match = matches.get(item.id);
		const asset = assets.find(({ id }) => id === match?.candidateId);
		const file = picked.find(({ id }) => id === match?.candidateId)?.file;
		const name = asset?.name ?? file?.name;
		return { media: item, match: match && name ? { name, by: match.by, asset, file } : null };
	});
}

const linkTo = ({ id, type, name, duration }: MediaAsset): LinkedMedia => ({
	id,
	kind: type,
	name,
	duration: duration ? secondsToTicks(duration) : undefined,
});

/** Adds the picked files to the project, each one once. */
async function linkMedia({
	found,
	onProgress,
}: {
	found: FoundMedia[];
	onProgress?: (share: number) => void;
}): Promise<Map<string, LinkedMedia>> {
	const editor = EditorCore.getInstance();
	const projectId = editor.project.getActive().metadata.id;
	const links = new Map<string, LinkedMedia>();
	const added = new Map<File, LinkedMedia | null>();
	for (const [index, { media, match }] of found.entries()) {
		onProgress?.(index / found.length);
		if (match?.asset) links.set(media.id, linkTo(match.asset));
		if (!match?.file) continue;
		if (!added.has(match.file)) {
			const [processed] = await processMediaAssets({ files: [match.file] });
			const asset = processed && (await editor.media.addMediaAsset({ projectId, asset: processed }));
			added.set(match.file, asset ? linkTo(asset) : null);
		}
		const link = added.get(match.file);
		if (link) links.set(media.id, link);
	}
	onProgress?.(1);
	return links;
}

export const isTimelineEmpty = ({ main, overlay, audio }: SceneTracks) =>
	[main, ...overlay, ...audio].every(({ elements }) => elements.length === 0);

export type ImportPlace = "this timeline" | "new scene";

export interface ImportSummary {
	clips: number;
	/** Files that are still missing. Their clips are placeholders. */
	offline: OfflineMedia[];
	warnings: string[];
}

const countClips = ({ main, overlay, audio }: SceneTracks) =>
	[main, ...overlay, ...audio].reduce((sum, { elements }) => sum + elements.length, 0);

function insertCaptions({ timeline }: ImportedTimeline): ImportSummary {
	const captions = timeline.tracks.flatMap(({ clips }) =>
		clips.flatMap(({ title, start, duration }) =>
			title ? [{ text: title.text, startTime: ticksToSeconds(start), duration: ticksToSeconds(duration) }] : [],
		),
	);
	insertCaptionChunksAsTextTrack({ editor: EditorCore.getInstance(), captions });
	return { clips: captions.length, offline: [], warnings: [] };
}

/** Puts an imported timeline in the open project, as one undo step. */
export async function applyImport({
	imported,
	files = [],
	place = "this timeline",
	onProgress,
}: {
	imported: ImportedTimeline;
	/** Media picked by the person, besides what came with the timeline. */
	files?: File[];
	place?: ImportPlace;
	onProgress?: (share: number) => void;
}): Promise<ImportSummary> {
	const editor = EditorCore.getInstance();
	editor.playback.pause();
	const { timeline, format } = imported;
	// Subtitles join the timeline that is open instead of replacing it.
	if (format === "srt" || format === "vtt") return insertCaptions(imported);

	const found = findMedia({ media: timeline.media, files: [...imported.mediaFiles, ...files] });
	const links = await linkMedia({ found, onProgress });
	const project = editor.project.getActive();
	const { settings } = project;
	const isNewScene = place === "new scene";
	const canvasSize = isNewScene ? settings.canvasSize : (timeline.size ?? settings.canvasSize);
	const { tracks, bookmarks, offline, warnings } = placeTimeline({
		timeline,
		links,
		canvasSize,
		defaults: elementDefaults(),
		createId: generateUUID,
	});

	const scenes = editor.scenes.getScenes();
	const active = editor.scenes.getActiveScene();
	const scene: TScene = {
		...(isNewScene ? buildDefaultScene({ name: timeline.name || imported.fileName, isMain: false }) : active),
		tracks,
		bookmarks,
		updatedAt: new Date(),
	};
	const isSameRate = Math.abs(rateToFloat(settings.fps) - rateToFloat(timeline.rate)) < 0.001;
	if (isNewScene && !isSameRate) {
		warnings.push(
			`This timeline was made at ${Number(rateToFloat(timeline.rate).toFixed(3))} frames a second, and the project stays at ${Number(rateToFloat(settings.fps).toFixed(3))}.`,
		);
	}
	editor.command.execute({
		ripple: false,
		command: new PlaceTimelineCommand({
			scenes: isNewScene
				? [...scenes, scene]
				: scenes.map((item) => (item.id === active.id ? scene : item)),
			sceneId: scene.id,
			settings: isNewScene
				? settings
				: {
						...settings,
						fps: timeline.rate,
						fpsLocked: true,
						canvasSize,
						...(timeline.size && {
							canvasSizeMode: "custom" as const,
							lastCustomCanvasSize: canvasSize,
						}),
					},
		}),
	});
	editor.playback.seek({ time: 0 as MediaTime });
	const projectId = project.metadata.id;
	// Older ones stay: undo can bring their clips back.
	rememberOffline({ projectId, offline: [...offline, ...readOffline(projectId)] });
	return { clips: countClips(tracks), offline, warnings };
}

/** For the projects page, where nothing is open yet. */
export async function importAsNewProject({
	imported,
	files,
	onProgress,
}: Omit<Parameters<typeof applyImport>[0], "place">): Promise<ImportSummary & { projectId: string; name: string }> {
	const editor = EditorCore.getInstance();
	const name = imported.timeline.name || fileStem(imported.fileName);
	const projectId = await editor.project.createNewProject({ name });
	try {
		const summary = await applyImport({ imported, files, onProgress });
		if (!(await editor.project.saveCurrentProject())) throw new Error("The project couldn't be saved. The disk may be full.");
		return { ...summary, projectId, name };
	} catch (error) {
		await editor.project.deleteProjects({ ids: [projectId] });
		throw error;
	}
}

/** Files the open project asks for but doesn't have. */
export function listOffline(): OfflineMedia[] {
	const editor = EditorCore.getInstance();
	const project = editor.project.getActiveOrNull();
	if (!project) return [];
	return findOffline({
		tracks: editor.scenes.getScenes().map(({ tracks }) => tracks),
		knownIds: new Set(editor.media.getAssets().map(({ id }) => id)),
		remembered: readOffline(project.metadata.id),
	});
}

/** Now that the real length is known, clips can be stretched to all of it. */
function fitToLength({ tracks, asset }: { tracks: SceneTracks; asset: MediaAsset }): SceneTracks {
	const length = asset.duration ? secondsToTicks(asset.duration) : null;
	const fit = <TElement extends TimelineElement>(element: TElement): TElement => {
		if (!length || (element.type !== "video" && element.type !== "audio")) return element;
		if (!("mediaId" in element) || element.mediaId !== asset.id) return element;
		const used = Math.round(getSourceSpanAtClipTime({ clipTime: element.duration, retime: element.retime }));
		const sourceDuration = Math.max(length, element.trimStart + used);
		return { ...element, sourceDuration, trimEnd: sourceDuration - element.trimStart - used };
	};
	return {
		main: { ...tracks.main, elements: tracks.main.elements.map(fit) },
		overlay: tracks.overlay.map(
			(track) => ({ ...track, elements: track.elements.map((element) => fit(element)) }) as typeof track,
		),
		audio: tracks.audio.map((track) => ({ ...track, elements: track.elements.map(fit) })),
	};
}

export interface RelinkSummary {
	linked: string[];
	missing: OfflineMedia[];
}

/** Gives placeholder clips their files back. */
export async function relinkOffline({
	files,
	onProgress,
}: {
	files: File[];
	onProgress?: (share: number) => void;
}): Promise<RelinkSummary> {
	const editor = EditorCore.getInstance();
	const projectId = editor.project.getActive().metadata.id;
	const offline = listOffline();
	const picked = files.map((file, index) => ({ file, id: `file:${index}` }));
	const { matched } = relinkMedia({ media: offline, candidates: picked.map(candidateFromFile) });
	const linked: string[] = [];
	for (const [index, { mediaId, candidateId }] of matched.entries()) {
		onProgress?.(index / matched.length);
		const item = offline.find(({ id }) => id === mediaId);
		const file = picked.find(({ id }) => id === candidateId)?.file;
		if (!item || !file) continue;
		const [processed] = await processMediaAssets({ files: [file] });
		if (!processed) continue;
		const asset: MediaAsset = { ...processed, id: item.placeholderId };
		await storageService.saveMediaAsset({ projectId, mediaAsset: asset });
		const scenes = editor.scenes
			.getScenes()
			.map((scene) => ({ ...scene, tracks: fitToLength({ tracks: scene.tracks, asset }) }));
		editor.media.setAssets({ assets: [...editor.media.getAssets(), asset] });
		editor.scenes.setScenes({ scenes });
		editor.timeline.updateTracks(editor.scenes.getActiveScene().tracks);
		linked.push(item.name);
	}
	onProgress?.(1);
	editor.save.markDirty();
	return { linked, missing: listOffline() };
}
