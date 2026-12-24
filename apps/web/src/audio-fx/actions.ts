// The one-click audio tools. Each is a single undo step and reports what it did.

import { hasExpression, hasKeyframesForPath, withChannelKeys } from "@/animation";
import type { ScalarAnimationKey } from "@/animation/types";
import { analyze } from "@/audio-analysis/analyze";
import type { BeatGrid } from "@/audio-analysis/beats";
import { LoudnessMeter, type LoudnessReport } from "@/audio-analysis/loudness";
import { invertRanges, type SilenceOptions } from "@/audio-analysis/silence";
import type { TimeRange } from "@/audio-analysis/types";
import { Command, type CommandResult } from "@/commands/base-command";
import {
	SetMasterVolumeCommand,
	SetTrackAudioCommand,
	type TrackAudioPatch,
} from "@/commands/timeline/track/set-track-audio";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import { EditorCore } from "@/core";
import type { Bookmark, SceneTracks, TimelineElement, TScene } from "@/timeline";
import { VOLUME_DB_MAX, VOLUME_DB_MIN } from "@/timeline/audio-constants";
import {
	type AudioCapableElement,
	getElementVolume,
	resolveEffectiveAudioGain,
} from "@/timeline/audio-state";
import { canElementHaveAudio } from "@/timeline/element-utils";
import { updateSceneInArray } from "@/timeline/scenes";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { applyCuts, areLinked } from "./apply-cuts";
import { alignInside, type TickRange } from "./cut-ranges";
import { gainToDb } from "./dsp/levels";
import { type DuckShape, isDuckKey, planDucking, removeDucking } from "./ducking";
import { AudioFilePool } from "./engine/file-source";
import { mixPlan } from "./engine/mix";
import { openClip } from "./engine/open-clip";
import { type MixPlan, orderedTracks } from "./engine/plan";
import { renderPlanChunks } from "./engine/render";
import { clipsPlan, renderSignal, scenePlan, sceneSeconds } from "./engine/scene-audio";
import {
	getMasterVolumeDb,
	getTrackAudio,
	TRACK_VOLUME_MAX,
	TRACK_VOLUME_MIN,
} from "./track-audio";
import { findVoicePreset, voicePresetParams } from "./voice-presets";

const VOICE_RATE = 16_000;
const MUSIC_RATE = 22_050;
const MEASURE_RATE = 48_000;
/** Mean speech score above which a clip counts as someone talking. */
const SPEECH_SCORE = 0.4;

/** Loudness that publishing platforms ask for. */
export const LOUDNESS_TARGETS = [
	{ lufs: -14, label: "YouTube, Spotify, TikTok" },
	{ lufs: -16, label: "Podcasts, Apple" },
	{ lufs: -23, label: "TV (EBU R 128)" },
] as const;

const editorCore = () => EditorCore.getInstance();
const sceneTracks = () => editorCore().scenes.getActiveScene().tracks;
const toTicks = (seconds: number) => roundMediaTime({ time: seconds * TICKS_PER_SECOND });

function allElements(tracks: SceneTracks): TimelineElement[] {
	return orderedTracks(tracks).flatMap((track) => track.elements as TimelineElement[]);
}

function requireClips(elementIds: readonly string[]): AudioCapableElement[] {
	const wanted = new Set(elementIds);
	const clips = allElements(sceneTracks())
		.filter((element) => wanted.has(element.id))
		.filter(canElementHaveAudio);
	if (clips.length === 0) throw new Error("Select a clip with sound first.");
	return clips;
}

function mapClips(
	tracks: SceneTracks,
	update: (element: AudioCapableElement) => AudioCapableElement,
): SceneTracks {
	const apply = <TTrack extends { elements: TimelineElement[] }>(track: TTrack): TTrack => ({
		...track,
		elements: track.elements.map((element) =>
			canElementHaveAudio(element) ? update(element) : element,
		),
	});
	return {
		overlay: tracks.overlay.map((track) => apply(track)),
		main: apply(tracks.main),
		audio: tracks.audio.map((track) => apply(track)),
	};
}

/** One undo step. The caller's result already closes its own gaps, so ripple editing stays out of it. */
function commitTracks(after: SceneTracks): void {
	editorCore().command.execute({
		command: new TracksSnapshotCommand({ before: sceneTracks(), after }),
		ripple: false,
	});
}

function editClips(
	elementIds: readonly string[],
	update: (element: AudioCapableElement) => AudioCapableElement,
): void {
	const wanted = new Set(elementIds);
	commitTracks(
		mapClips(sceneTracks(), (element) => (wanted.has(element.id) ? update(element) : element)),
	);
}

export function setTrackAudio({ trackId, ...patch }: { trackId: string } & TrackAudioPatch): void {
	const track = orderedTracks(sceneTracks()).find(({ id }) => id === trackId);
	if (track?.type !== "video" && track?.type !== "audio") {
		throw new Error("Only video and audio tracks have sound.");
	}
	editorCore().command.execute({ command: new SetTrackAudioCommand({ trackId, patch }) });
}

export function setMasterVolume({ volumeDb }: { volumeDb: number }): void {
	editorCore().command.execute({ command: new SetMasterVolumeCommand({ volumeDb }) });
}

/** Mixer settings of every track with sound, for a mixer or an agent to read. */
export function readMixer() {
	const tracks = sceneTracks();
	return {
		masterVolumeDb: getMasterVolumeDb(tracks),
		tracks: orderedTracks(tracks)
			.filter((track) => track.type === "video" || track.type === "audio")
			.map((track) => ({ id: track.id, name: track.name, type: track.type, ...getTrackAudio(track) })),
	};
}

export function applyVoicePreset({
	elementIds,
	presetId,
}: {
	elementIds: readonly string[];
	presetId: string;
}): void {
	const preset = findVoicePreset(presetId);
	if (!preset) throw new Error(`There is no voice preset called "${presetId}".`);
	const params = voicePresetParams(preset);
	requireClips(elementIds);
	editClips(elementIds, (element) => ({
		...element,
		params: { ...element.params, ...params },
		// Keyframes on a setting would hide the preset's value.
		animations:
			element.animations &&
			Object.fromEntries(Object.entries(element.animations).filter(([path]) => !(path in params))),
	}));
}

/** Cuts the pauses out of clips and closes the gaps. Audio taken from a video is cut with it. */
export async function removeSilences({
	elementIds,
	onProgress,
	...options
}: {
	elementIds: readonly string[];
	onProgress?: (progress: number) => void;
} & SilenceOptions): Promise<{ cuts: number; removedSeconds: number }> {
	const clips = requireClips(elementIds);
	const before = sceneTracks();
	const { numerator, denominator } = editorCore().project.getActive().settings.fps;
	const ticksPerFrame = (TICKS_PER_SECOND * denominator) / numerator;
	const cuts = new Map<string, TickRange[]>();
	let done = 0;
	for (const clip of clips) {
		if (cuts.has(clip.id)) continue;
		const plan = clipsPlan(new Set([clip.id]));
		if (plan.clips.length === 0) continue;
		const start = clip.startTime / TICKS_PER_SECOND;
		const signal = await renderSignal({
			plan,
			start,
			end: start + clip.duration / TICKS_PER_SECOND,
			sampleRate: VOICE_RATE,
			channels: 1,
			onProgress: (share) => onProgress?.((done + share * 0.95) / clips.length),
		});
		const silences = await analyze("silences", signal, options, { giveAway: true });
		const ranges = silences.flatMap((range) => {
			const aligned = alignInside(
				{
					start: clip.startTime + range.start * TICKS_PER_SECOND,
					end: Math.min(clip.startTime + clip.duration, clip.startTime + range.end * TICKS_PER_SECOND),
				},
				ticksPerFrame,
			);
			return aligned ? [aligned] : [];
		});
		if (ranges.length > 0) {
			for (const element of allElements(before)) {
				if (element.id === clip.id || areLinked(element, clip)) cuts.set(element.id, ranges);
			}
		}
		onProgress?.(++done / clips.length);
	}
	if (sceneTracks() !== before) {
		throw new Error("The timeline changed while listening for silences. Try again.");
	}
	const all = clips.flatMap(({ id }) => cuts.get(id) ?? []);
	const unique = new Map(all.map((range) => [`${range.start}-${range.end}`, range]));
	if (unique.size > 0) commitTracks(applyCuts({ tracks: before, cuts }));
	const removed = [...unique.values()].reduce((sum, { start, end }) => sum + end - start, 0);
	return { cuts: unique.size, removedSeconds: removed / TICKS_PER_SECOND };
}

export interface AutoDuckOptions {
	/** Clips to lower. Without any, clips on audio tracks that don't sound like speech. */
	musicIds?: readonly string[];
	/** Clips to make room for. Without any, everything on other tracks. */
	voiceIds?: readonly string[];
	/** How much quieter, in dB. */
	amountDb?: number;
	/** Seconds. */
	attack?: number;
	release?: number;
	hold?: number;
}

/** Lowers music while someone talks, as volume keyframes that can be edited afterwards. */
export async function autoDuck({
	musicIds = [],
	voiceIds = [],
	amountDb = 12,
	attack = 0.2,
	release = 0.6,
	hold = 0.5,
}: AutoDuckOptions = {}): Promise<{ musicIds: string[]; speechRanges: number }> {
	const before = sceneTracks();
	const music = musicIds.length > 0 ? requireClips(musicIds) : await findMusic(before);
	if (music.length === 0) throw new Error("No music found. Select the music clip and try again.");
	const lowered = new Set(music.map(({ id }) => id));
	const musicTracks = new Set(
		orderedTracks(before)
			.filter((track) => track.elements.some(({ id }) => lowered.has(id)))
			.map(({ id }) => id),
	);
	const voices = clipsPlan(
		new Set(
			voiceIds.length > 0
				? voiceIds
				: scenePlan()
						.clips.filter((clip) => !musicTracks.has(clip.trackId))
						.map(({ id }) => id),
		),
	);
	const speech = await findSpeech({ plan: voices, isKnownVoice: voiceIds.length > 0 });
	if (speech.length === 0) throw new Error("No speech found to make room for.");
	if (sceneTracks() !== before) {
		throw new Error("The timeline changed while listening for speech. Try again.");
	}

	const shape: DuckShape = {
		amountDb,
		attack: attack * TICKS_PER_SECOND,
		release: release * TICKS_PER_SECOND,
		hold: hold * TICKS_PER_SECOND,
	};
	let hasDucked = false;
	const after = mapClips(before, (element) => {
		if (!lowered.has(element.id)) return element;
		const plain = withoutDucking(element);
		const keys = planDucking({
			speech: speech.map(({ start, end }) => ({
				start: start * TICKS_PER_SECOND,
				end: end * TICKS_PER_SECOND,
			})),
			clip: { start: element.startTime, end: element.startTime + element.duration },
			shape,
			keys: volumeKeys(plain),
			levelAt: (time) =>
				gainToDb(
					resolveEffectiveAudioGain({
						element: { ...plain, params: { ...plain.params, muted: false } },
						localTime: time / TICKS_PER_SECOND,
					}),
				),
			minDb: VOLUME_DB_MIN,
		});
		hasDucked ||= keys.some(isDuckKey);
		return withVolumeKeys(plain, keys.map(toScalarKey));
	});
	if (!hasDucked) throw new Error("Nobody speaks while the music plays, so nothing was lowered.");
	commitTracks(after);
	return { musicIds: [...lowered], speechRanges: speech.length };
}

/** Takes automatic ducking off again and leaves the user's own keyframes. */
export function removeAutoDuck({ elementIds }: { elementIds: readonly string[] }): void {
	requireClips(elementIds);
	editClips(elementIds, withoutDucking);
}

function volumeKeys(element: AudioCapableElement): ScalarAnimationKey[] {
	const data = element.animations?.volume;
	return data && "keys" in data && Array.isArray(data.keys)
		? (data.keys as ScalarAnimationKey[])
		: [];
}

function toScalarKey(key: { id: string; time: number; value: number }): ScalarAnimationKey {
	return {
		segmentToNext: "linear",
		tangentMode: "flat",
		...key,
		time: roundMediaTime({ time: key.time }),
	};
}

function withVolumeKeys(
	element: AudioCapableElement,
	keys: ScalarAnimationKey[],
): AudioCapableElement {
	const { volume: current, ...others } = element.animations ?? {};
	// A formula on the volume stays when its keyframes are rewritten.
	const volume = hasExpression(current) ? withChannelKeys({ channel: current, keys }) : { keys };
	const animations = keys.length > 0 || hasExpression(volume) ? { ...others, volume } : others;
	return {
		...element,
		animations: Object.keys(animations).length > 0 ? animations : undefined,
	};
}

function withoutDucking(element: AudioCapableElement): AudioCapableElement {
	const keys = volumeKeys(element);
	const kept = removeDucking(keys);
	return kept.length === keys.length && kept.every((key, index) => key === keys[index])
		? element
		: withVolumeKeys(element, kept);
}

async function speechScore(element: AudioCapableElement): Promise<number> {
	const plan = clipsPlan(new Set([element.id]));
	if (plan.clips.length === 0) return 1;
	const duration = element.duration / TICKS_PER_SECOND;
	const middle = (element.startTime + element.duration / 2) / TICKS_PER_SECOND;
	const reach = Math.min(duration, 30) / 2;
	const signal = await renderSignal({
		plan,
		start: middle - reach,
		end: middle + reach,
		sampleRate: VOICE_RATE,
		channels: 1,
	});
	const scores = await analyze("speech", signal, {}, { giveAway: true });
	return scores.reduce((sum, score) => sum + score, 0) / Math.max(1, scores.length);
}

async function findMusic(tracks: SceneTracks): Promise<AudioCapableElement[]> {
	const music: AudioCapableElement[] = [];
	for (const element of tracks.audio.flatMap((track) => track.elements)) {
		if ((await speechScore(element)) < SPEECH_SCORE) music.push(element);
	}
	return music;
}

async function findSpeech({
	plan,
	isKnownVoice,
}: {
	plan: MixPlan;
	isKnownVoice: boolean;
}): Promise<TimeRange[]> {
	if (plan.clips.length === 0) return [];
	const end = Math.max(...plan.clips.map(({ timing }) => timing.end));
	const signal = await renderSignal({ plan, start: 0, end, sampleRate: VOICE_RATE, channels: 1 });
	const [silences, scores] = await Promise.all([
		analyze("silences", signal, { minSeconds: 0.25, paddingSeconds: 0.03 }),
		analyze("speech", signal, {}),
	]);
	return invertRanges(silences, end).filter(
		(range) =>
			isKnownVoice ||
			scores
				.slice(Math.floor(range.start), Math.ceil(range.end))
				.some((score) => score >= SPEECH_SCORE),
	);
}

export interface NormalizeResult {
	/** LUFS before and after; null for silence. */
	before: number | null;
	after: number | null;
	gainDb: number;
	/** The fader ran out before the target was reached. */
	isLimitedByRange: boolean;
	/** Peaks that the safety limiter now has to hold back, in dB. */
	limitedPeakDb: number;
}

async function measurePlan(plan: MixPlan): Promise<LoudnessReport> {
	const meter = new LoudnessMeter({ sampleRate: MEASURE_RATE, channels: 2 });
	const files = new AudioFilePool();
	const [start, end] = [
		Math.min(...plan.clips.map(({ timing }) => timing.start)),
		Math.max(...plan.clips.map(({ timing }) => timing.end)),
	];
	try {
		for await (const { left, right } of mixPlan({
			plan,
			range: {
				startFrame: Math.max(0, Math.round(start * MEASURE_RATE)),
				endFrame: Math.round(end * MEASURE_RATE),
			},
			sampleRate: MEASURE_RATE,
			chunkFrames: MEASURE_RATE,
			open: (clip) => openClip({ clip, files, sampleRate: MEASURE_RATE }),
		})) {
			meter.push([left, right]);
		}
	} finally {
		files.dispose();
	}
	return meter.report();
}

/** Measures what the export will measure, limiter included. */
export async function measureMix(plan: MixPlan = scenePlan()): Promise<LoudnessReport> {
	const meter = new LoudnessMeter({ sampleRate: MEASURE_RATE, channels: 2 });
	for await (const chunk of renderPlanChunks({
		plan,
		start: 0,
		end: sceneSeconds(),
		sampleRate: MEASURE_RATE,
		chunkSeconds: 5,
	})) {
		meter.push([chunk.getChannelData(0), chunk.getChannelData(1)]);
	}
	return meter.report();
}

/** Sets the master fader so the whole mix has the loudness a platform asks for. */
export async function normalizeMix({ targetLufs }: { targetLufs: number }): Promise<NormalizeResult> {
	const plan = scenePlan();
	if (plan.clips.length === 0) throw new Error("There is no sound on the timeline.");
	const current = getMasterVolumeDb(sceneTracks());
	const open = await measurePlan({ ...plan, masterVolumeDb: 0 });
	if (open.integrated === null) throw new Error("The mix is silent.");
	const wanted = targetLufs - open.integrated;
	const fit = (value: number) =>
		Math.round(Math.min(TRACK_VOLUME_MAX, Math.max(TRACK_VOLUME_MIN, value)) * 10) / 10;
	let volumeDb = fit(wanted);
	let after = open.integrated + volumeDb;
	if (open.truePeak + volumeDb > -0.2) {
		// The limiter takes some loudness away; one correction gets within a tenth or so.
		after = (await measureMix({ ...plan, masterVolumeDb: volumeDb })).integrated ?? after;
		const corrected = fit(volumeDb + targetLufs - after);
		if (corrected !== volumeDb && Math.abs(corrected - volumeDb) <= 3) {
			volumeDb = corrected;
			after = (await measureMix({ ...plan, masterVolumeDb: volumeDb })).integrated ?? after;
		}
	}
	if (volumeDb !== current) setMasterVolume({ volumeDb });
	return {
		before: open.integrated + current,
		after,
		gainDb: volumeDb - current,
		isLimitedByRange: Math.abs(wanted - fit(wanted)) > 0.1,
		limitedPeakDb: Math.max(0, open.truePeak + volumeDb),
	};
}

/** Changes the volume of each clip so it has the target loudness on its own. */
export async function normalizeClips({
	elementIds,
	targetLufs,
}: {
	elementIds: readonly string[];
	targetLufs: number;
}): Promise<(NormalizeResult & { elementId: string })[]> {
	const clips = requireClips(elementIds);
	const results: (NormalizeResult & { elementId: string })[] = [];
	for (const clip of clips) {
		const plan = clipsPlan(new Set([clip.id]));
		if (plan.clips.length === 0) continue;
		const report = await measurePlan(plan);
		if (report.integrated === null) continue;
		const wanted = targetLufs - report.integrated;
		const volume = getElementVolume({ element: clip });
		const highest = hasKeyframesForPath({ animations: clip.animations, propertyPath: "volume" })
			? Math.max(...volumeKeys(clip).map(({ value }) => value))
			: volume;
		const gainDb = Math.round(Math.min(wanted, VOLUME_DB_MAX - highest) * 10) / 10;
		results.push({
			elementId: clip.id,
			before: report.integrated,
			after: report.integrated + gainDb,
			gainDb,
			isLimitedByRange: wanted - gainDb > 0.1,
			limitedPeakDb: Math.max(0, report.truePeak + gainDb),
		});
	}
	if (results.length === 0) throw new Error("The selected clips are silent.");
	const gains = new Map(results.map(({ elementId, gainDb }) => [elementId, gainDb]));
	const clamp = (value: number) => Math.min(VOLUME_DB_MAX, Math.max(VOLUME_DB_MIN, value));
	editClips([...gains.keys()], (element) => {
		const gain = gains.get(element.id) ?? 0;
		const volume = clamp(getElementVolume({ element }) + gain);
		const keys = volumeKeys(element).map((key) => ({ ...key, value: clamp(key.value + gain) }));
		return {
			...(keys.length > 0 ? withVolumeKeys(element, keys) : element),
			params: { ...element.params, volume: Math.round(volume * 10) / 10 },
		};
	});
	return results;
}

const BEAT_NOTE = "Beat";

/** Finds the beat of some clips, or of the whole mix. Times are timeline seconds. */
export async function detectSceneBeats({
	elementIds = [],
}: {
	elementIds?: readonly string[];
} = {}): Promise<BeatGrid> {
	const plan = elementIds.length > 0 ? clipsPlan(new Set(elementIds)) : scenePlan();
	if (plan.clips.length === 0) throw new Error("There is no sound to find a beat in.");
	const start = Math.max(0, Math.min(...plan.clips.map(({ timing }) => timing.start)));
	const end = Math.max(...plan.clips.map(({ timing }) => timing.end));
	const signal = await renderSignal({ plan, start, end, sampleRate: MUSIC_RATE, channels: 1 });
	const grid = await analyze("beats", signal, {}, { giveAway: true });
	return { ...grid, beats: grid.beats.map((beat) => beat + start) };
}

/** Marks beats on the timeline, so clips snap to them. Replaces earlier beat markers. */
export async function addBeatMarkers({
	elementIds,
	every = 1,
}: {
	elementIds?: readonly string[];
	/** 1 marks each beat, 4 usually each bar. */
	every?: number;
} = {}): Promise<{ bpm: number | null; markers: number }> {
	const { bpm, beats } = await detectSceneBeats({ elementIds });
	if (beats.length === 0) throw new Error("No steady beat found.");
	const { numerator, denominator } = editorCore().project.getActive().settings.fps;
	const ticksPerFrame = (TICKS_PER_SECOND * denominator) / numerator;
	const times = new Set(
		beats
			.filter((_, index) => index % Math.max(1, Math.round(every)) === 0)
			.map((beat) => toTicks((Math.round((beat * TICKS_PER_SECOND) / ticksPerFrame) * ticksPerFrame) / TICKS_PER_SECOND)),
	);
	const kept = editorCore()
		.scenes.getActiveScene()
		.bookmarks.filter(({ note }) => note !== BEAT_NOTE);
	const taken = new Set(kept.map(({ time }) => time));
	const added = [...times].filter((time) => !taken.has(time)).map((time) => ({ time, note: BEAT_NOTE }));
	editorCore().command.execute({
		command: new SetBookmarksCommand([...kept, ...added].sort((a, b) => a.time - b.time)),
		ripple: false,
	});
	return { bpm, markers: added.length };
}

export function removeBeatMarkers(): void {
	const { bookmarks } = editorCore().scenes.getActiveScene();
	editorCore().command.execute({
		command: new SetBookmarksCommand(bookmarks.filter(({ note }) => note !== BEAT_NOTE)),
		ripple: false,
	});
}

class SetBookmarksCommand extends Command {
	private savedScenes: TScene[] | null = null;

	constructor(private readonly bookmarks: Bookmark[]) {
		super();
	}

	execute(): CommandResult | undefined {
		const { scenes } = editorCore();
		this.savedScenes = [...scenes.getScenes()];
		scenes.setScenes({
			scenes: updateSceneInArray({
				scenes: this.savedScenes,
				sceneId: scenes.getActiveScene().id,
				updates: { bookmarks: this.bookmarks },
			}),
		});
		return undefined;
	}

	undo(): void {
		if (this.savedScenes) editorCore().scenes.setScenes({ scenes: this.savedScenes });
	}
}
