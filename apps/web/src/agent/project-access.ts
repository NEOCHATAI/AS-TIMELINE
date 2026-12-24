// What every agent tool needs: finding clips, checking arguments, and
// describing the project in plain seconds.

import { parseEffectParamPath } from "@/animation/effect-param-channel";
import { InsertElementCommand } from "@/commands/timeline";
import { EditorCore } from "@/core";
import { isStill } from "@/editing/freeze";
import { effectsRegistry } from "@/effects/registry";
import { getExpressions } from "@/expressions/apply";
import { frameRateToFloat } from "@/fps/utils";
import type { MediaAsset } from "@/media/types";
import type { ParamDefinition } from "@/params";
import { getMediaFolders } from "@/media-folders/actions";
import { getMarkedRange } from "@/range/read";
import { getSourceSpanAtClipTime } from "@/retime";
import type { ElementType, RetimeConfig, TimelineElement, TimelineTrack } from "@/timeline";
import { canElementGoOnTrack } from "@/timeline/placement";
import { getTransition } from "@/transitions/definitions";
import type { ElementTransition } from "@/transitions/types";
import { type MediaTime, mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { describeCompositing } from "./describe-compositing";
import { describeNested } from "./describe-nested";
import { editorReady } from "./host";

export interface AgentContext {
	navigate: (href: string) => void;
}

export type Handler = (
	args: Record<string, unknown>,
	context: AgentContext,
) => Promise<unknown>;

export const core = () => EditorCore.getInstance();
export const toTime = (seconds: number) => mediaTimeFromSeconds({ seconds });
export const toSeconds = (time: number) =>
	Math.round(mediaTimeToSeconds({ time: time as MediaTime }) * 1000) / 1000;

export function handler<TArgs>(
	run: (args: TArgs, context: AgentContext) => Promise<unknown> | unknown,
): Handler {
	return async (args, context) => run(args as TArgs, context);
}

export async function waitFor(
	condition: () => boolean,
	what: string,
	timeoutMs = 30_000,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!condition()) {
		if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 40));
	}
}

export function requireProject() {
	const project = core().project.getActiveOrNull();
	if (!project || editorReady.projectId !== project.metadata.id) {
		throw new Error(
			"No project is open. Call open_project (see list_projects) or create_project first.",
		);
	}
	return project;
}

export function sceneTracks() {
	return core().scenes.getActiveScene().tracks;
}

export function listTracks(): Array<{ track: TimelineTrack; role: string }> {
	const tracks = sceneTracks();
	return [
		...tracks.overlay.map((track) => ({ track, role: "overlay" })),
		{ track: tracks.main as TimelineTrack, role: "main" },
		...tracks.audio.map((track) => ({ track, role: "audio" })),
	];
}

export function findTrack(trackId: string): TimelineTrack {
	const match = listTracks().find(({ track }) => track.id === trackId);
	if (!match) throw new Error(`No track with id ${trackId}`);
	return match.track;
}

export function findClip(elementId: string): {
	track: TimelineTrack;
	element: TimelineElement;
} {
	for (const { track } of listTracks()) {
		const element = (track.elements as TimelineElement[]).find(
			(candidate) => candidate.id === elementId,
		);
		if (element) return { track, element };
	}
	throw new Error(`No clip with id ${elementId}. Call get_timeline for ids.`);
}

/** Refuse up front: a command that fails midway would corrupt undo history. */
export function requireCompatibleTrack(type: ElementType, track: TimelineTrack) {
	if (!canElementGoOnTrack({ elementType: type, trackType: track.type })) {
		throw new Error(
			`A ${type} clip can't go on a ${track.type} track (${track.id}).`,
		);
	}
}

export function findOverlap({
	track,
	start,
	duration,
	ignoreId,
}: {
	track: TimelineTrack;
	start: number;
	duration: number;
	ignoreId?: string;
}): TimelineElement | undefined {
	return (track.elements as TimelineElement[]).find(
		(element) =>
			element.id !== ignoreId &&
			start < element.startTime + element.duration &&
			element.startTime < start + duration,
	);
}

function describeTransition(transition: ElementTransition | undefined) {
	return transition
		? { type: transition.type, duration: toSeconds(transition.duration) }
		: undefined;
}

export type EffectParamInput = Record<string, number | string | boolean>;

/** Long settings (a LUT, a curve) would flood what agents read back. */
export function shortenParam(value: unknown) {
	return typeof value === "string" && value.length > 160
		? `<${value.length} characters>`
		: value;
}

export function requireEffectParams(
	effect: string,
	params: EffectParamInput | undefined,
) {
	if (!effectsRegistry.has(effect)) {
		throw new Error(`Unknown effect "${effect}". Look one up with find_effects.`);
	}
	requireParams({ owner: effect, definitions: effectsRegistry.get(effect).params, params });
}

export function requireParams({
	owner: effect,
	definitions,
	params,
}: {
	owner: string;
	definitions: readonly ParamDefinition[];
	params: EffectParamInput | undefined;
}) {
	for (const [key, value] of Object.entries(params ?? {})) {
		const definition = definitions.find((candidate) => candidate.key === key);
		if (!definition) {
			throw new Error(
				`${effect} has no parameter "${key}". It has: ${definitions.map((item) => item.key).join(", ")}`,
			);
		}
		if (definition.type === "number") {
			const { min, max = Number.POSITIVE_INFINITY } = definition;
			if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
				throw new Error(`${key} must be a number from ${min} to ${max}.`);
			}
		} else if (definition.type === "select") {
			const allowed = definition.options.map((option) => option.value);
			if (typeof value !== "string" || !allowed.includes(value)) {
				throw new Error(`${key} must be one of: ${allowed.join(", ")}.`);
			}
		} else if (definition.type === "boolean") {
			if (typeof value !== "boolean") throw new Error(`${key} must be true or false.`);
		} else if (definition.type === "color") {
			if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
				throw new Error(`${key} must be a colour like #00b140.`);
			}
		} else if (typeof value !== "string") {
			throw new Error(`${key} must be text.`);
		}
	}
}

export function requireTransition(type: string) {
	if (type !== "none" && !getTransition(type)) {
		throw new Error(
			`Unknown transition "${type}". Look one up with find_effects, kind transition, or pass none.`,
		);
	}
}

/** The curve as shares of the clip's footage, the way update_clip takes it. */
function describeRamp({ element, retime }: { element: TimelineElement; retime: RetimeConfig }) {
	const span = getSourceSpanAtClipTime({ clipTime: element.duration, retime });
	return retime.curve?.map(({ at, rate }) => ({ at: Number((at / span).toFixed(4)), speed: Number(rate.toFixed(3)) }));
}

function describeFormulas(element: TimelineElement) {
	const formulas = getExpressions({ element });
	return Object.keys(formulas).length > 0 ? formulas : undefined;
}

export function describeClip(track: TimelineTrack, element: TimelineElement) {
	const params = element.params;
	const retime = "retime" in element ? element.retime : undefined;
	return {
		id: element.id,
		trackId: track.id,
		type: element.type,
		name: element.name,
		start: toSeconds(element.startTime),
		duration: toSeconds(element.duration),
		end: toSeconds(element.startTime + element.duration),
		sourceStart: toSeconds(element.trimStart),
		sourceDuration: element.sourceDuration
			? toSeconds(element.sourceDuration)
			: undefined,
		speed: retime?.rate ?? 1,
		isStill: isStill(retime) || undefined,
		link: element.linkId,
		label: element.colorLabel,
		speedRamp: retime?.curve && describeRamp({ element, retime }),
		reverse: retime?.reverse,
		slowMotion: retime?.smooth === "flow" ? "smooth" : retime?.smooth,
		mediaId: "mediaId" in element ? element.mediaId : undefined,
		text: params.content,
		volumeDb: params.volume,
		muted: params.muted,
		opacity: params.opacity,
		x: params["transform.positionX"],
		y: params["transform.positionY"],
		scaleX: params["transform.scaleX"],
		scaleY: params["transform.scaleY"],
		rotation: params["transform.rotate"],
		...(params["transform.threeD"] === true && { threeD: true, tilt: params["transform.rotateX"], turn: params["transform.rotateY"], depth: params["transform.positionZ"] }),
		...describeNested(element),
		...describeCompositing({ element, tracks: sceneTracks() }),
		stabilized: element.type === "video" && element.stabilizer ? element.stabilizer.mode : undefined,
		cutOut: element.type === "video" ? element.cutout?.model : undefined,
		formulas: describeFormulas(element),
		color: params.color,
		fontSize: params.fontSize,
		fontFamily: params.fontFamily,
		hidden: "hidden" in element ? element.hidden : undefined,
		effectType: element.type === "effect" ? element.effectType : undefined,
		effectParams: element.type === "effect" ? Object.fromEntries(Object.entries(params).map(([key, value]) => [key, shortenParam(value)])) : undefined,
		transitionIn: describeTransition(element.transitionIn),
		transitionOut: describeTransition(element.transitionOut),
		animatedEffectParams: Object.keys(element.animations ?? {})
			.map((path) => parseEffectParamPath({ propertyPath: path }))
			.filter((target) => target !== null)
			.map((target) => `${target.effectId}.${target.paramKey}`),
		effects:
			"effects" in element && element.effects?.length
				? element.effects.map(({ id, type, params, enabled }) => ({
						id,
						type,
						params: Object.fromEntries(
							Object.entries(params).map(([key, value]) => [key, shortenParam(value)]),
						),
						enabled,
					}))
				: undefined,
	};
}

export function describeClipById(elementId: string) {
	const { track, element } = findClip(elementId);
	return describeClip(track, element);
}

export function describeAsset(asset: MediaAsset) {
	return {
		mediaId: asset.id,
		name: asset.name,
		type: asset.type,
		duration: asset.duration,
		width: asset.width,
		height: asset.height,
		fps: asset.fps,
		hasAudio: asset.hasAudio,
	};
}

/** The part of the timeline the person marked with an in and an out point. */
export function describeMarked() {
	const range = getMarkedRange({ editor: core() });
	return range ? { start: toSeconds(range.start), end: toSeconds(range.end) } : undefined;
}

/** The media library's folders, or undefined without any. */
export function describeFolders() {
	const folders = getMediaFolders({ editor: core() });
	return folders.length > 0 ? folders.map(({ id, name, assetIds }) => ({ folderId: id, name, mediaIds: assetIds })) : undefined;
}

export function describeTimeline() {
	const project = requireProject();
	const editor = core();
	const { canvasSize, fps } = project.settings;
	return {
		project: {
			id: project.metadata.id,
			name: project.metadata.name,
			width: canvasSize.width,
			height: canvasSize.height,
			fps: frameRateToFloat(fps),
			duration: toSeconds(editor.timeline.getTotalDuration()),
		},
		playhead: toSeconds(editor.playback.getCurrentTime()),
		/** What the person has selected. */
		selected: editor.selection.getSelectedElements().map(({ elementId }) => elementId),
		markedPart: describeMarked(),
		tracks: listTracks().map(({ track, role }) => ({
			id: track.id,
			type: track.type,
			role,
			locked: track.locked || undefined,
			clips: (track.elements as TimelineElement[])
				.toSorted((a, b) => a.startTime - b.startTime)
				.map((element) => describeClip(track, element)),
		})),
		media: editor.media.getAssets().filter(({ nested }) => !nested).map(describeAsset),
		mediaFolders: describeFolders(),
	};
}

export function insertClip({
	element,
	trackId,
}: {
	element: ConstructorParameters<typeof InsertElementCommand>[0]["element"];
	trackId?: string;
}) {
	if (trackId) {
		const track = findTrack(trackId);
		requireCompatibleTrack(element.type, track);
		const clash = findOverlap({
			track,
			start: element.startTime,
			duration: element.duration,
		});
		if (clash) {
			throw new Error(
				`That time range on track ${trackId} overlaps clip ${clash.id}.`,
			);
		}
	}
	const command = new InsertElementCommand({
		element,
		placement: trackId ? { mode: "explicit", trackId } : { mode: "auto" },
	});
	core().command.execute({ command });
	return describeClipById(command.getElementId());
}
