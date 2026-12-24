// Implementations of the AI agent tools. Names and argument schemas live in
// shell/agent/manifest.mjs; the shell validates arguments before they get here.
// Every edit goes through the editor's command stack, so agent changes show up
// live in the timeline and can be undone like hand edits.

import { hasKeyframesForPath } from "@/animation";
import { buildEffectParamPath } from "@/animation/effect-param-channel";
import { buildGraphicParamPath } from "@/animation/graphic-param-channel";
import { BatchCommand } from "@/commands";
import {
	AddClipEffectCommand,
	MoveElementCommand,
	UpdateElementsCommand,
} from "@/commands/timeline";
import { EditorCore } from "@/core";
import { editorHref, PROJECTS_HREF } from "@/editor/routes";
import { effectsRegistry } from "@/effects/registry";
import type { ExportCodec, ExportFormat, ExportQuality } from "@/export";
import { createFileDestination } from "@/export/destination";
import { loadFonts } from "@/fonts/google-fonts";
import { importTimeline } from "@/interchange";
import { applyImport, type ImportPlace } from "@/interchange/app/import-project";
import { floatToFrameRate } from "@/fps/utils";
import { fileType, importSpecialFiles } from "@/media/import-files";
import { processMediaAssets } from "@/media/processing";
import { listEffects, listTransitions, packsReady } from "@/packs";
import type { ParamValues } from "@/params";
import {
	fitRamp,
	footageLength,
	getSourceSpanAtClipTime,
	getTimelineDurationForSourceSpan,
	moveRetimeStart,
	reverseFootage,
	SPEED_RAMPS,
} from "@/retime";
import { CanvasRenderer } from "@/services/renderer/canvas-renderer";
import { buildScene } from "@/services/renderer/scene-builder";
import { IS_3D_KEY } from "@/space/clip-params";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import { buildCaptionChunks } from "@/transcription/caption";
import type { TranscriptionLanguage, TranscriptionModelId } from "@/transcription/types";
import type { AudioElement, ElementType, RetimeConfig, VideoElement } from "@/timeline";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import {
	buildEffectElement,
	buildElementFromMedia,
	buildTextElement,
} from "@/timeline/element-utils";
import { applyTransition, findCuts } from "@/transitions/apply";
import { DEFAULT_TRANSITION_SECONDS, getTransition } from "@/transitions/definitions";
import {
	type MediaTime,
	roundMediaTime,
	subMediaTime,
	ZERO_MEDIA_TIME,
} from "@/wasm";
import { editorReady, getHost } from "./host";
import {
	type AgentContext,
	core,
	describeAsset,
	describeClipById,
	describeTimeline,
	type EffectParamInput,
	findClip,
	findOverlap,
	findTrack,
	type Handler,
	handler,
	insertClip,
	listTracks,
	requireCompatibleTrack,
	requireEffectParams,
	requireParams,
	requireProject,
	requireTransition,
	sceneTracks,
	toSeconds,
	toTime,
	waitFor,
} from "./project-access";
import { assistHandlers } from "./assist-tools";
import { type BatchStep, runBatch } from "./batch";
import { describeTimelines, libraryHandlers } from "./library-tools";
import { effectSetting, motionHandlers } from "./motion-tools";
import { listenToTimeline, transcribeTimeline, watchMedia, watchTimeline } from "./senses";
import { colorHandlers } from "./color-tools";
import { compositingHandlers } from "./compositing-tools";
import { editingHandlers } from "./editing-tools";
import { rangeHandlers, requireFreeRenderer } from "./range-tools";
import { scriptHandlers } from "./script-tools";
import { studioHandlers } from "./studio-tools";

export type { AgentContext };

async function leaveCurrentProject() {
	const editor = core();
	if (!editor.project.getActiveOrNull()) return;
	editor.playback.pause();
	await editor.project.prepareExit();
	if (editor.save.getHasFailed()) throw new Error("The open project can't be saved, maybe because the disk is full. It stays open so nothing is lost.");
	editor.project.closeProject();
	editorReady.projectId = null;
}

async function showProject(projectId: string, context: AgentContext) {
	context.navigate(editorHref(projectId));
	await waitFor(
		() => editorReady.projectId === projectId,
		"the project to finish loading",
		// The first load after an update can be slow on a hard disk.
		100_000,
	);
}

interface TextStyleArgs {
	x?: number;
	y?: number;
	fontSize?: number;
	color?: string;
	fontFamily?: string;
	bold?: boolean;
	italic?: boolean;
	align?: string;
	backgroundColor?: string;
}

function textStyleParams(style: TextStyleArgs): ParamValues {
	const params: ParamValues = {};
	if (style.x !== undefined) params["transform.positionX"] = style.x;
	if (style.y !== undefined) params["transform.positionY"] = style.y;
	if (style.fontSize !== undefined) params.fontSize = style.fontSize;
	if (style.color !== undefined) params.color = style.color;
	if (style.fontFamily !== undefined) params.fontFamily = style.fontFamily;
	if (style.bold !== undefined) {
		params.fontWeight = style.bold ? "bold" : "normal";
	}
	if (style.italic !== undefined) {
		params.fontStyle = style.italic ? "italic" : "normal";
	}
	if (style.align !== undefined) params.textAlign = style.align;
	if (style.backgroundColor !== undefined) {
		params["background.enabled"] = true;
		params["background.color"] = style.backgroundColor;
	}
	return params;
}

interface UpdateClipArgs extends TextStyleArgs {
	elementId: string;
	trackId?: string;
	start?: number;
	duration?: number;
	sourceStart?: number;
	speed?: number;
	speedRamp?: string | Array<{ at: number; speed: number }>;
	reverse?: boolean;
	keepPitch?: boolean;
	slowMotion?: "off" | "blend" | "smooth";
	volumeDb?: number;
	muted?: boolean;
	opacity?: number;
	scale?: number;
	rotation?: number;
	threeD?: boolean;
	tilt?: number;
	turn?: number;
	depth?: number;
	hidden?: boolean;
	text?: string;
}

const VISUAL: ElementType[] = ["video", "image", "text", "sticker", "graphic"];
const AUDIBLE: ElementType[] = ["video", "audio"];

/** Which clip types each update_clip field means something for. */
const FIELD_TYPES: Partial<Record<keyof UpdateClipArgs, ElementType[]>> = {
	text: ["text"],
	color: ["text"],
	fontSize: ["text"],
	fontFamily: ["text"],
	bold: ["text"],
	italic: ["text"],
	align: ["text"],
	backgroundColor: ["text"],
	x: VISUAL,
	y: VISUAL,
	scale: VISUAL,
	rotation: VISUAL,
	threeD: VISUAL,
	tilt: VISUAL,
	turn: VISUAL,
	depth: VISUAL,
	opacity: VISUAL,
	hidden: VISUAL,
	speed: AUDIBLE,
	speedRamp: AUDIBLE,
	reverse: AUDIBLE,
	keepPitch: AUDIBLE,
	slowMotion: ["video"],
	sourceStart: AUDIBLE,
	volumeDb: AUDIBLE,
	muted: AUDIBLE,
};

const TIMING_FIELDS = [
	"duration",
	"sourceStart",
	"speed",
	"speedRamp",
	"reverse",
	"keepPitch",
	"slowMotion",
] as const satisfies ReadonlyArray<keyof UpdateClipArgs>;

/** How the clip plays after an edit, and where its footage then starts and ends. */
function readRetime({ element, args }: { element: VideoElement | AudioElement; args: UpdateClipArgs }) {
	const turns = args.reverse !== undefined && args.reverse !== (element.retime?.reverse ?? false);
	const footage = turns ? { ...element, ...reverseFootage({ ...element, retime: element.retime }) } : element;
	const trimStart = args.sourceStart !== undefined ? toTime(args.sourceStart) : roundMediaTime({ time: footage.trimStart });
	const trimEnd = roundMediaTime({ time: footage.trimEnd });
	const next: RetimeConfig = {
		rate: 1,
		...moveRetimeStart({ retime: footage.retime, sourceDelta: trimStart - footage.trimStart }),
	};
	if (args.speed !== undefined) {
		next.rate = args.speed;
		next.curve = undefined;
		next.maintainPitch = args.speed !== 1;
	}
	if (args.speedRamp !== undefined) {
		const points =
			typeof args.speedRamp === "string"
				? SPEED_RAMPS.find(({ id }) => id === args.speedRamp)?.points
				: args.speedRamp.map(({ at, speed }) => ({ at, rate: speed }));
		if (!points) {
			throw new Error(`Unknown ramp. Use one of ${SPEED_RAMPS.map(({ id }) => id).join(", ")}, or a list of points.`);
		}
		const sourceSpan = footageLength(element) - trimStart - trimEnd;
		next.curve = fitRamp({ points, sourceSpan });
		next.maintainPitch = true;
		if (!next.curve) throw new Error("A ramp needs at least two points at different places.");
	}
	if (args.keepPitch !== undefined) next.maintainPitch = args.keepPitch;
	if (args.slowMotion !== undefined) next.smooth = args.slowMotion === "smooth" ? "flow" : args.slowMotion;
	const isPlain = next.rate === 1 && !next.curve && !next.reverse && !next.maintainPitch && (next.smooth ?? "off") === "off";
	return { trimStart, trimEnd, retime: isPlain ? undefined : next };
}

async function updateClip(args: UpdateClipArgs) {
	requireProject();
	const { track, element } = findClip(args.elementId);
	for (const key of Object.keys(args) as Array<keyof UpdateClipArgs>) {
		const types = FIELD_TYPES[key];
		if (types && !types.includes(element.type)) {
			throw new Error(`${key} doesn't apply to a ${element.type} clip.`);
		}
	}
	if (args.fontFamily) await loadFonts({ families: [args.fontFamily] });
	const isRetimable = element.type === "video" || element.type === "audio";
	if (args.slowMotion !== undefined && element.type !== "video") {
		throw new Error("slowMotion is for video clips.");
	}

	// Work out the resulting time range so bad edits are rejected up front.
	const hasNewTiming = TIMING_FIELDS.some((field) => args[field] !== undefined);
	const { trimStart, trimEnd: oldTrimEnd, retime } = isRetimable
		? readRetime({ element, args })
		: { trimStart: element.trimStart, trimEnd: element.trimEnd, retime: undefined };
	let duration: MediaTime = element.duration;
	let trimEnd: MediaTime = oldTrimEnd;

	if (isRetimable && hasNewTiming) {
		const sourceDuration = roundMediaTime({ time: footageLength(element) });
		const requestedSpan =
			args.duration !== undefined
				? getSourceSpanAtClipTime({ clipTime: toTime(args.duration), retime })
				: sourceDuration - trimStart - oldTrimEnd;
		const span = roundMediaTime({ time: requestedSpan });
		if (span <= 0 || trimStart + span > sourceDuration + toTime(0.05)) {
			throw new Error(
				`Trim is outside the source, which is ${toSeconds(sourceDuration)}s long.`,
			);
		}
		trimEnd = roundMediaTime({
			time: Math.max(0, sourceDuration - trimStart - span),
		});
		duration = roundMediaTime({
			time: getTimelineDurationForSourceSpan({ sourceSpan: span, retime }),
		});
	} else if (args.duration !== undefined) {
		duration = toTime(args.duration);
	}

	const targetTrack = args.trackId ? findTrack(args.trackId) : track;
	requireCompatibleTrack(element.type, targetTrack);
	const startTime =
		args.start !== undefined ? toTime(args.start) : element.startTime;
	const clash = findOverlap({
		track: targetTrack,
		start: startTime,
		duration,
		ignoreId: element.id,
	});
	if (clash) {
		throw new Error(
			`That edit would overlap clip ${clash.id} (${toSeconds(clash.startTime)}s to ${toSeconds(clash.startTime + clash.duration)}s). Move or trim it first.`,
		);
	}

	const params = textStyleParams(args);
	if (args.text !== undefined) params.content = args.text;
	if (args.volumeDb !== undefined) params.volume = args.volumeDb;
	if (args.muted !== undefined) params.muted = args.muted;
	if (args.opacity !== undefined) params.opacity = args.opacity;
	if (args.rotation !== undefined) params["transform.rotate"] = args.rotation;
	if (args.tilt !== undefined) params["transform.rotateX"] = args.tilt;
	if (args.turn !== undefined) params["transform.rotateY"] = args.turn;
	if (args.depth !== undefined) params["transform.positionZ"] = args.depth;
	// Tilting a flat clip would do nothing, so it becomes a 3D layer.
	const isPlacedIn3D = args.tilt !== undefined || args.turn !== undefined || args.depth !== undefined;
	if (args.threeD !== undefined || isPlacedIn3D) params[IS_3D_KEY] = args.threeD ?? true;
	if (args.scale !== undefined) {
		params["transform.scaleX"] = args.scale;
		params["transform.scaleY"] = args.scale;
	}

	const patch: Record<string, unknown> = {};
	if (Object.keys(params).length > 0) patch.params = params;
	if (args.hidden !== undefined) patch.hidden = args.hidden;
	if (args.start !== undefined) patch.startTime = startTime;
	if (hasNewTiming) {
		patch.trimStart = trimStart;
		patch.trimEnd = trimEnd;
		patch.duration = duration;
		if (isRetimable) {
			patch.retime = retime?.curve
				? { ...retime, rate: getSourceSpanAtClipTime({ clipTime: duration, retime }) / duration }
				: retime;
		}
	}

	const commands = [];
	if (Object.keys(patch).length > 0) {
		commands.push(
			new UpdateElementsCommand({
				updates: [{ trackId: track.id, elementId: element.id, patch }],
			}),
		);
	}
	if (targetTrack.id !== track.id) {
		commands.push(
			new MoveElementCommand({
				moves: [
					{
						sourceTrackId: track.id,
						targetTrackId: targetTrack.id,
						elementId: element.id,
						newStartTime: startTime,
					},
				],
			}),
		);
	}
	if (commands.length === 0) throw new Error("Nothing to change was provided.");

	core().command.execute({
		command: commands.length === 1 ? commands[0] : new BatchCommand(commands),
	});
	return describeClipById(element.id);
}

const TIMELINE_FILES = new Set(["otio", "otioz", "xml", "fcpxml", "edl"]);

/** Effects, looks, fonts, subtitles, animations and other editors' timelines. */
async function importOtherFiles({ files, media, place }: { files: File[]; media: File[]; place?: ImportPlace }) {
	const timelines = files.filter(({ name }) => TIMELINE_FILES.has(fileType(name)));
	const rest = files.filter((file) => !timelines.includes(file));
	const failed: Array<{ name: string; error: string }> = [];
	const timelineResults = [];
	for (const file of timelines) {
		try {
			// Its media comes along in the same call, or is in the project already.
			const imported = await importTimeline({ files: [file, ...media] });
			// Placing it in the open timeline replaces what is there, so that is only the default for an empty one.
			const isEmpty = core().timeline.getTotalDuration() === 0;
			const { clips, offline, warnings } = await applyImport({ imported, place: place ?? (isEmpty ? "this timeline" : "new scene") });
			timelineResults.push({ name: file.name, clips, missingMedia: offline.map(({ name }) => name), warnings });
		} catch (error) {
			failed.push({ name: file.name, error: error instanceof Error ? error.message : "It couldn't be read" });
		}
	}
	const result = rest.length > 0 ? await importSpecialFiles({ editor: core(), files: rest }) : null;
	failed.push(...(result?.failed ?? []).map(({ name, reason }) => ({ name, error: reason })));
	const summary = {
		...(timelineResults.length > 0 && { timelines: timelineResults }),
		...(result && result.effects.length > 0 && { effects: result.effects }),
		...(result && result.fonts.length > 0 && { fonts: result.fonts }),
		...(result && result.captions > 0 && { captions: result.captions }),
		...(result && result.animations.length > 0 && { animations: result.animations }),
		...(result && result.notes.length > 0 && { notes: result.notes }),
	};
	return {
		summary: Object.keys(summary).length > 0 ? summary : null,
		failed,
		/** Media found inside a zip. */
		media: result?.media ?? [],
		usesMedia: timelineResults.length > 0,
	};
}

function byCategory(entries: readonly { type: string; category: string }[]): Record<string, string[]> {
	const groups: Record<string, string[]> = {};
	for (const { type, category } of entries) (groups[category] ??= []).push(type);
	return groups;
}

export const agentHandlers: Record<string, Handler> = {
	...studioHandlers,
	...motionHandlers,
	...libraryHandlers,
	...assistHandlers,
	...rangeHandlers,
	...scriptHandlers,
	...editingHandlers,
	...compositingHandlers,
	...colorHandlers,

	edit_many: handler<{ steps: BatchStep[] }>(({ steps }, context) => {
		requireProject();
		return runBatch({ steps, handlers: agentHandlers, context, history: core().command });
	}),

	get_status: handler(async () => {
		await packsReady();
		const editor = core();
		const project = editor.project.getActiveOrNull();
		return {
			app: "AS: TIMELINE",
			openProject:
				project && editorReady.projectId === project.metadata.id
					? { id: project.metadata.id, name: project.metadata.name }
					: null,
			canUndo: editor.command.canUndo(),
			canRedo: editor.command.canRedo(),
			// Names only: find_effects gives the settings.
			effects: byCategory(listEffects()),
			transitions: byCategory(listTransitions()),
		};
	}),

	list_projects: handler(async () => {
		await core().project.loadAllProjects();
		return core()
			.project.getSavedProjects()
			.map(({ id, name, duration, updatedAt }) => ({
				id,
				name,
				duration: toSeconds(duration),
				updatedAt,
			}));
	}),

	create_project: handler<{
		name: string;
		width?: number;
		height?: number;
		fps?: number;
	}>(async ({ name, width, height, fps }, context) => {
		if ((width === undefined) !== (height === undefined)) {
			throw new Error("Pass width and height together.");
		}
		const editor = core();
		await leaveCurrentProject();
		const projectId = await editor.project.createNewProject({ name });
		if (width && height) {
			await editor.project.updateSettings({
				settings: {
					canvasSize: { width, height },
					lastCustomCanvasSize: { width, height },
					canvasSizeMode: "custom",
				},
				pushHistory: false,
			});
		}
		if (fps) {
			await editor.project.updateSettings({
				settings: { fps: floatToFrameRate(fps), fpsLocked: true },
				pushHistory: false,
			});
		}
		if (!(await editor.project.saveCurrentProject())) throw new Error("The new project couldn't be saved. The disk may be full.");
		await showProject(projectId, context);
		return describeTimeline();
	}),

	open_project: handler<{ projectId: string }>(
		async ({ projectId }, context) => {
			const editor = core();
			await editor.project.loadAllProjects();
			if (!editor.project.getSavedProjects().some((p) => p.id === projectId)) {
				throw new Error(`No project with id ${projectId}`);
			}
			if (editorReady.projectId !== projectId) {
				await leaveCurrentProject();
				await showProject(projectId, context);
			}
			return describeTimeline();
		},
	),

	close_project: handler(async (_args, context) => {
		await leaveCurrentProject();
		context.navigate(PROJECTS_HREF);
		// Until the page has changed, a reload would open the project again.
		await waitFor(() => window.location.pathname.startsWith("/projects"), "the projects page to open", 30_000);
		return { closed: true };
	}),

	get_timeline: handler(() => ({ ...describeTimeline(), timelines: describeTimelines() })),

	// The shell has already checked each path and turned it into a one-off URL.
	import_media: handler<{
		files: Array<{
			url: string;
			name: string;
			mimeType: string;
			lastModified: number;
		}>;
		place?: ImportPlace;
	}>(async ({ files, place }) => {
		const project = requireProject();
		const imported = [];
		const failed: Array<{ name: string; error: string }> = [];
		const media: File[] = [];
		const others: File[] = [];
		for (const { url, name, mimeType, lastModified } of files) {
			const response = await fetch(url);
			if (!response.ok) {
				failed.push({ name, error: "Could not read the file" });
				continue;
			}
			const file = new File([await response.blob()], name, { type: mimeType, lastModified });
			(mimeType ? media : others).push(file);
		}
		const added = others.length > 0 ? await importOtherFiles({ files: others, media, place }) : null;
		if (added) failed.push(...added.failed);
		for (const file of [...(added?.usesMedia ? [] : media), ...(added?.media ?? [])]) {
			const { name } = file;
			const [processed] = await processMediaAssets({ files: [file] });
			if (!processed || (processed.type !== "image" && !processed.duration)) {
				failed.push({ name, error: "Unsupported or damaged media" });
				continue;
			}
			const asset = await core().media.addMediaAsset({
				projectId: project.metadata.id,
				asset: processed,
			});
			if (!asset) {
				failed.push({ name, error: "Could not store the file" });
				continue;
			}
			imported.push(describeAsset(asset));
		}
		if (imported.length === 0 && !added?.summary) {
			throw new Error(
				failed.map(({ name, error }) => `${name}: ${error}`).join("; "),
			);
		}
		return { ...(imported.length > 0 ? { imported } : {}), ...added?.summary, ...(failed.length > 0 ? { failed } : {}) };
	}),

	add_clip: handler<{
		mediaId: string;
		start?: number;
		duration?: number;
		sourceStart?: number;
		trackId?: string;
	}>(({ mediaId, start, duration, sourceStart = 0, trackId }) => {
		requireProject();
		const editor = core();
		const asset = editor.media.getAssets().find((item) => item.id === mediaId);
		if (!asset) throw new Error(`No media with id ${mediaId}`);

		const isStill = asset.type === "image";
		const fullLength = isStill
			? DEFAULT_NEW_ELEMENT_DURATION
			: toTime(asset.duration ?? 0);
		const trimStart = isStill ? ZERO_MEDIA_TIME : toTime(sourceStart);
		const length =
			duration !== undefined
				? toTime(duration)
				: roundMediaTime({ time: fullLength - trimStart });
		if (length <= 0) throw new Error("The clip would have no length.");
		if (!isStill && trimStart + length > fullLength + toTime(0.05)) {
			throw new Error(`${asset.name} is only ${asset.duration}s long.`);
		}

		const main = sceneTracks().main;
		const endOfMain = main.elements.reduce(
			(end, element) => Math.max(end, element.startTime + element.duration),
			0,
		);
		const startTime =
			start !== undefined
				? toTime(start)
				: roundMediaTime({ time: asset.type === "audio" ? 0 : endOfMain });

		const element = buildElementFromMedia({
			mediaId,
			mediaType: asset.type,
			name: asset.name,
			duration: isStill ? length : fullLength,
			startTime,
		});
		element.trimStart = trimStart;
		element.duration = length;
		if (!isStill) {
			element.trimEnd = roundMediaTime({
				time: Math.max(0, fullLength - trimStart - length),
			});
		}

		const preferMain =
			asset.type !== "audio" &&
			!findOverlap({ track: main, start: startTime, duration: length });
		return insertClip({
			element,
			trackId: trackId ?? (preferMain ? main.id : undefined),
		});
	}),

	add_text: handler<
		TextStyleArgs & {
			text: string;
			start: number;
			duration?: number;
			trackId?: string;
		}
	>(async ({ text, start, duration, trackId, ...style }) => {
		requireProject();
		if (style.fontFamily) await loadFonts({ families: [style.fontFamily] });
		const element = buildTextElement({
			raw: {
				name: text.slice(0, 40),
				duration: duration ? toTime(duration) : DEFAULT_NEW_ELEMENT_DURATION,
				params: { content: text, ...textStyleParams(style) },
			},
			startTime: toTime(start),
		});
		return insertClip({ element, trackId });
	}),

	add_captions: handler<{
		cues: Array<{ start: number; end: number; text: string }>;
		fontSize?: number;
		color?: string;
	}>(({ cues, fontSize, color }) => {
		requireProject();
		const sorted = cues
			.map((cue) => ({ ...cue, text: cue.text.trim() }))
			.toSorted((a, b) => a.start - b.start);
		for (const [index, cue] of sorted.entries()) {
			if (!cue.text) throw new Error(`The cue at ${cue.start}s is blank.`);
			if (cue.end - cue.start < 0.05) {
				throw new Error(`Cue "${cue.text}" must last at least 0.05s.`);
			}
			if (index > 0 && cue.start < sorted[index - 1].end) {
				throw new Error(`Cues overlap around ${cue.start}s.`);
			}
		}
		const trackId = insertCaptionChunksAsTextTrack({
			editor: core(),
			captions: sorted.map((cue) => ({
				text: cue.text,
				startTime: cue.start,
				duration: cue.end - cue.start,
				style: {
					...(fontSize !== undefined ? { fontSize } : {}),
					...(color !== undefined ? { color } : {}),
				},
			})),
		});
		return { trackId, count: sorted.length };
	}),

	update_clip: handler<UpdateClipArgs>(updateClip),

	split_clip: handler<{ elementId: string; time: number }>(
		({ elementId, time }) => {
			requireProject();
			const { track, element } = findClip(elementId);
			const splitTime = toTime(time);
			if (
				splitTime <= element.startTime ||
				splitTime >= element.startTime + element.duration
			) {
				throw new Error(
					`Split time must be inside the clip (${toSeconds(element.startTime)}s to ${toSeconds(element.startTime + element.duration)}s).`,
				);
			}
			const [right] = core().timeline.splitElements({
				elements: [{ trackId: track.id, elementId }],
				splitTime,
			});
			return {
				left: describeClipById(elementId),
				right: right ? describeClipById(right.elementId) : null,
			};
		},
	),

	delete_clips: handler<{ elementIds: string[] }>(({ elementIds }) => {
		requireProject();
		const elements = elementIds.map((elementId) => ({
			trackId: findClip(elementId).track.id,
			elementId,
		}));
		core().timeline.deleteElements({ elements });
		return { deleted: elementIds.length };
	}),

	add_effect: handler<{
		elementId: string;
		effect: string;
		params?: EffectParamInput;
	}>(async ({ elementId, effect, params }) => {
		requireProject();
		await packsReady();
		requireEffectParams(effect, params);
		const { track, element } = findClip(elementId);
		if (element.type === "audio" || element.type === "effect") {
			throw new Error("Effects only apply to visual clips.");
		}
		if (effectsRegistry.get(effect).layerOnly) throw new Error(`${effect} only works as a layer. Use add_effect_layer, or add_camera for the 3D camera.`);
		core().command.execute({
			command: new AddClipEffectCommand({
				trackId: track.id,
				elementId,
				effectType: effect,
				params,
			}),
		});
		return describeClipById(elementId);
	}),

	animate_effect: handler<{
		elementId: string;
		effectId?: string;
		param: string;
		keyframes: Array<{ time: number; value: number | string | boolean }>;
	}>(({ elementId, effectId, param, keyframes }) => {
		requireProject();
		const { track, element } = findClip(elementId);
		const { type, propertyPath } = effectSetting({ element, effectId, param });
		if (keyframes.length === 0) throw new Error("Give at least one keyframe.");
		const clipEnd = element.startTime + element.duration;
		for (const { time, value } of keyframes) {
			requireEffectParams(type, { [param]: value });
			const at = toTime(time);
			if (at < element.startTime || at > clipEnd) {
				throw new Error(
					`Keyframe time ${time}s is outside the clip (${toSeconds(element.startTime)}s to ${toSeconds(clipEnd)}s).`,
				);
			}
		}
		core().timeline.upsertKeyframes({
			keyframes: keyframes.map(({ time, value }) => ({
				trackId: track.id,
				elementId,
				propertyPath,
				time: subMediaTime({ a: toTime(time), b: element.startTime }),
				value,
			})),
		});
		return describeClipById(elementId);
	}),

	update_effect: handler<{ elementId: string; effectId?: string; params?: EffectParamInput; enabled?: boolean }>(({ elementId, effectId, params, enabled }) => {
		requireProject();
		const { track, element } = findClip(elementId);
		if (!params && enabled === undefined) throw new Error("Pass params, enabled or both.");
		const isLayer = element.type === "effect";
		const effects = ("effects" in element && element.effects) || [];
		const effect = effects.find(({ id }) => id === effectId);
		if (!isLayer && !effect) throw new Error(`Clip ${elementId} has no effect ${effectId ?? "without an effectId"}. See its effects in get_timeline.`);
		if (isLayer && enabled !== undefined) throw new Error("An effect layer can't be switched off. Delete it with delete_clips; undo brings it back.");
		requireEffectParams(isLayer ? element.effectType : (effect?.type ?? ""), params);
		const patch = isLayer
			? { params: { ...element.params, ...params } }
			: { effects: effects.map((other) => (other.id === effectId ? { ...other, params: { ...other.params, ...params }, enabled: enabled ?? other.enabled } : other)) };
		core().timeline.updateElements({ updates: [{ trackId: track.id, elementId, patch }] });
		const animated = Object.keys(params ?? {}).filter((paramKey) =>
			hasKeyframesForPath({ animations: element.animations, propertyPath: isLayer || !effectId ? buildGraphicParamPath({ paramKey }) : buildEffectParamPath({ effectId, paramKey }) }),
		);
		return {
			clip: describeClipById(elementId),
			note: animated.length > 0 ? `Keyframes set ${animated.join(" and ")}, so the new value doesn't show. Use animate_effect.` : undefined,
		};
	}),

	remove_effect: handler<{ elementId: string; effectId: string }>(
		({ elementId, effectId }) => {
			requireProject();
			const { track, element } = findClip(elementId);
			const effects = "effects" in element ? element.effects : undefined;
			if (!effects?.some((effect) => effect.id === effectId)) {
				throw new Error(`Clip ${elementId} has no effect ${effectId}.`);
			}
			core().timeline.removeClipEffect({
				trackId: track.id,
				elementId,
				effectId,
			});
			return describeClipById(elementId);
		},
	),

	add_effect_layer: handler<{
		effect: string;
		start: number;
		duration?: number;
		params?: EffectParamInput;
	}>(async ({ effect, start, duration, params }) => {
		requireProject();
		await packsReady();
		requireEffectParams(effect, params);
		const element = buildEffectElement({
			effectType: effect,
			startTime: toTime(start),
			duration: duration !== undefined ? toTime(duration) : undefined,
		});
		element.params = { ...element.params, ...params };
		return insertClip({ element });
	}),

	set_transition: handler<{
		elementId: string;
		type: string;
		duration?: number;
		edge?: "in" | "out";
		params?: EffectParamInput;
	}>(async ({ elementId, type, duration = DEFAULT_TRANSITION_SECONDS, edge = "in", params }) => {
		requireProject();
		await packsReady();
		requireTransition(type);
		if (type !== "none") requireParams({ owner: type, definitions: getTransition(type)?.params ?? [], params });
		const { track, element } = findClip(elementId);
		const changed = applyTransition({
			editor: core(),
			targets: [{ trackId: track.id, element }],
			edge,
			type: type === "none" ? null : type,
			seconds: duration,
			params,
		});
		if (!changed) throw new Error(`A ${element.type} clip can't have transitions.`);
		return describeClipById(elementId);
	}),

	set_all_transitions: handler<{ type: string; duration?: number }>(
		async ({ type, duration = DEFAULT_TRANSITION_SECONDS }) => {
			requireProject();
			await packsReady();
			requireTransition(type);
			const cuts = findCuts(sceneTracks().main);
			if (cuts.length === 0) {
				throw new Error("The main track has no cuts: it needs touching clips.");
			}
			return {
				cuts: applyTransition({
					editor: core(),
					targets: cuts,
					edge: "in",
					type: type === "none" ? null : type,
					seconds: duration,
				}),
			};
		},
	),

	set_playhead: handler<{ time: number }>(({ time }) => {
		requireProject();
		core().playback.seek({ time: toTime(time) });
		return { playhead: toSeconds(core().playback.getCurrentTime()) };
	}),

	playback: handler<{ action: "play" | "pause" }>(({ action }) => {
		requireProject();
		if (action === "play") core().playback.play();
		else core().playback.pause();
		return { playing: core().playback.getIsPlaying() };
	}),

	capture_frame: handler<{ time?: number; maxWidth?: number }>(
		async ({ time, maxWidth = 960 }) => {
			const project = requireProject();
			const editor = core();
			const total = editor.timeline.getTotalDuration();
			if (total === 0) throw new Error("The timeline is empty.");
			editor.playback.pause();

			const { canvasSize, fps, background } = project.settings;
			const renderTime = Math.min(
				time !== undefined ? toTime(time) : editor.playback.getCurrentTime(),
				editor.timeline.getLastFrameTime(),
			);
			const full = document.createElement("canvas");
			full.width = canvasSize.width;
			full.height = canvasSize.height;
			await new CanvasRenderer({ ...canvasSize, fps }).renderToCanvas({
				node: buildScene({
					tracks: sceneTracks(),
					mediaAssets: editor.media.getAssets(),
					duration: total,
					canvasSize,
					background,
				}),
				time: renderTime,
				targetCanvas: full,
			});

			const ratio = Math.min(1, maxWidth / canvasSize.width);
			const scaled = document.createElement("canvas");
			scaled.width = Math.round(canvasSize.width * ratio);
			scaled.height = Math.round(canvasSize.height * ratio);
			scaled.getContext("2d")?.drawImage(full, 0, 0, scaled.width, scaled.height);
			return {
				time: toSeconds(renderTime),
				width: scaled.width,
				height: scaled.height,
				mimeType: "image/png",
				base64: scaled.toDataURL("image/png").split(",")[1],
			};
		},
	),

	watch_video: handler<{ start?: number; end?: number; frames?: number; width?: number }>(
		async ({ start = 0, end, frames, width }) => {
			requireProject();
			const editor = core();
			const total = toSeconds(editor.timeline.getTotalDuration());
			if (total === 0) throw new Error("The timeline is empty.");
			const last = Math.min(end ?? total, total);
			if (last <= start) throw new Error(`Nothing between ${start}s and ${last}s; the timeline is ${total}s long.`);
			editor.playback.pause();
			return watchTimeline({ editor, start, end: last, frames, width });
		},
	),

	watch_media: handler<{
		mediaId: string;
		start?: number;
		end?: number;
		frames?: number;
		width?: number;
		findShots?: boolean;
	}>(({ mediaId, findShots, ...range }) => {
		requireProject();
		const asset = core().media.getAssets().find(({ id }) => id === mediaId);
		if (!asset) throw new Error(`No media with id ${mediaId}. Call get_timeline for ids.`);
		return watchMedia({ asset, withScenes: findShots, ...range });
	}),

	listen: handler<{ start?: number; end?: number; sound?: boolean }>(async ({ sound, ...range }) => {
		requireProject();
		core().playback.pause();
		return listenToTimeline({ ...range, withSound: sound });
	}),

	transcribe: handler<{
		language?: TranscriptionLanguage;
		model?: TranscriptionModelId;
		words?: boolean;
		addCaptions?: boolean;
	}>(async ({ language, model, words, addCaptions }) => {
		requireProject();
		const editor = core();
		if (editor.timeline.getTotalDuration() === 0) throw new Error("The timeline is empty.");
		const { segments, ...spoken } = await transcribeTimeline({ editor, language, model, withWords: words });
		if (!addCaptions) return spoken;
		const captions = buildCaptionChunks({ segments });
		return { ...spoken, captionTrackId: insertCaptionChunksAsTextTrack({ editor, captions }), captions: captions.length };
	}),

	// The shell picks and validates the output path; we only stream bytes back.
	export_video: handler<{
		exportToken: string;
		format: ExportFormat;
		quality?: ExportQuality;
		codec?: ExportCodec;
		shortSide?: number;
		includeAudio?: boolean;
		start?: number;
		end?: number;
	}>(async ({ exportToken, start = 0, end, quality = "high", includeAudio = true, ...options }) => {
		const project = requireProject();
		const editor = core();
		const host = getHost();
		if (!host) throw new Error("Export is only available in the desktop app.");
		requireFreeRenderer();
		const total = editor.timeline.getTotalDuration();
		const range = { start: toTime(start), end: end === undefined ? total : toTime(end) };
		if (range.end <= range.start) throw new Error("end must come after start.");
		editor.playback.pause();

		const result = await editor.project.export({
			options: {
				...options,
				quality,
				includeAudio,
				fps: project.settings.fps,
				range,
				destination: createFileDestination({ host, token: exportToken }),
			},
		});
		editor.project.clearExportState();
		if (!result.success) throw new Error(result.error ?? "Export was cancelled.");
		return { duration: toSeconds(Math.min(range.end, total) - range.start) };
	}),

	undo: handler(() => {
		requireProject();
		core().command.undo();
		return describeTimeline();
	}),

	redo: handler(() => {
		requireProject();
		core().command.redo();
		return describeTimeline();
	}),
};
