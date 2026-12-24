// Reading text aloud: the desktop app has the voices, this puts what they say
// into the project and on the timeline.

import { TracksSnapshotCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { isCaption } from "@/subtitles/restyle";
import type { AudioElement, AudioTrack, ElementRef, SceneTracks, TextElement, UploadAudioElement } from "@/timeline";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { buildEmptyTrack } from "@/timeline/placement/track-factory";
import { generateUUID } from "@/utils/id";
import { type MediaTime, mediaTime, mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { speedsFor, startsFor } from "./fit";
import { type SpeechHost, speechHost, type Voice } from "./host";
import { joinSounds, readWave, secondsOf, type Sound, trimSilence, writeWave } from "./wave";

export const NEEDS_APP = "Reading aloud needs the desktop app, which uses the voices of your computer.";
const LONGEST_NAME = 40;
const FILE_NAME = /^Read aloud (\d+)(?:\.wav)?$/;

export class ReadingStoppedError extends Error {
	constructor() {
		super("Reading aloud was stopped.");
		this.name = "ReadingStoppedError";
	}
}

export interface ReadingOptions {
	voiceId?: string;
	/** 1 is the voice's own speed, from 0.5 to 2. */
	rate?: number;
	signal?: AbortSignal;
	onProgress?: (share: number) => void;
	/** Tests bring their own. */
	host?: SpeechHost | null;
}

export async function listVoices({ host = speechHost() }: { host?: SpeechHost | null } = {}): Promise<Voice[]> {
	if (!host) throw new Error(NEEDS_APP);
	const answer = await host.voices();
	if ("problem" in answer) throw new Error(answer.problem);
	return answer.voices;
}

async function speakAll({
	texts,
	rates,
	voiceId,
	signal,
	onProgress = () => {},
	host = speechHost(),
}: { texts: string[]; rates: number[] } & Omit<ReadingOptions, "rate">): Promise<Sound[]> {
	if (!host) throw new Error(NEEDS_APP);
	if (signal?.aborted) throw new ReadingStoppedError();
	const stop = () => void host.stop();
	signal?.addEventListener("abort", stop);
	const stopWatching = host.onProgress(onProgress);
	try {
		const answer = await host.speak({ texts, rates, voiceId });
		if (signal?.aborted || "isStopped" in answer) throw new ReadingStoppedError();
		if ("problem" in answer) throw new Error(answer.problem);
		if (answer.sounds.length !== texts.length) throw new Error("The voice stopped before it was done. Try again.");
		return answer.sounds.map((bytes) => {
			const sound = readWave(bytes);
			// Some text has nothing to say, such as "..." or a language the voice can't read.
			return trimSilence(sound) ?? { ...sound, samples: new Int16Array(0) };
		});
	} finally {
		signal?.removeEventListener("abort", stop);
		stopWatching();
	}
}

const NOTHING_SAID = "This voice has nothing to say for that text. Try a voice for its language.";

/** What a voice makes of a text, for listening to it or adding it. */
export async function speakText({ text, rate = 1, ...options }: { text: string } & ReadingOptions): Promise<Sound> {
	if (!text.trim()) throw new Error("Type the text to read aloud.");
	const [sound] = await speakAll({ ...options, texts: [text], rates: [rate] });
	if (sound.samples.length === 0) throw new Error(NOTHING_SAID);
	return sound;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function clipName(text: string): string {
	const line = oneLine(text);
	return line.length <= LONGEST_NAME ? line : `${line.slice(0, LONGEST_NAME).replace(/\s+\S*$/, "")}…`;
}

interface Clip {
	name: string;
	start: MediaTime;
	sound: Sound;
}

const endOf = ({ startTime, duration }: { startTime: number; duration: number }) => startTime + duration;

/** A track that has read-out clips or none at all, with room for the new ones. Never one with someone's music. */
function findTrack({ tracks, clips, readings }: { tracks: readonly AudioTrack[]; clips: readonly AudioElement[]; readings: ReadonlySet<string> }): AudioTrack | undefined {
	const free = tracks.filter(
		({ muted, locked, elements }) => !muted && !locked && elements.every((element) => clips.every((clip) => endOf(element) <= clip.startTime || element.startTime >= endOf(clip))),
	);
	const isReading = (element: AudioElement) => element.sourceType === "upload" && readings.has(element.mediaId);
	return free.find(({ elements }) => elements.some(isReading)) ?? free.find(({ elements }) => elements.length === 0);
}

/** Keeps the sounds as one file in the project, and gives each a clip of its own. One undo step. */
async function addClips({ editor, projectId, sceneId, clips }: { editor: EditorCore; projectId: string; sceneId: string; clips: readonly Clip[] }): Promise<ElementRef[]> {
	const isStillOpen = () => editor.project.getActiveOrNull()?.metadata.id === projectId && editor.scenes.getActiveSceneOrNull()?.id === sceneId;
	const { sound, starts } = joinSounds(clips.map((clip) => clip.sound));
	const total = secondsOf(sound);
	const numbers = editor.media.getAssets().map(({ name }) => Number(FILE_NAME.exec(name)?.[1] ?? 0));
	const file = new File([writeWave(sound)], `Read aloud ${Math.max(0, ...numbers) + 1}.wav`, { type: "audio/wav" });
	if (!isStillOpen()) throw new Error("The timeline was closed before the voice was done.");
	const asset = await editor.media.addMediaAsset({
		projectId,
		asset: { name: file.name, type: "audio", file, url: URL.createObjectURL(file), duration: total, hasAudio: true },
	});
	if (!asset) throw new Error("There was no room to store it.");
	if (!isStillOpen()) throw new Error("The timeline was closed before the voice was done.");

	const whole = mediaTimeFromSeconds({ seconds: total });
	const elements = clips.map((clip, index): AudioElement => {
		const trimStart = mediaTimeFromSeconds({ seconds: starts[index] });
		const duration = mediaTime({ ticks: Math.min(whole - trimStart, mediaTimeFromSeconds({ seconds: secondsOf(clip.sound) })) });
		const element = buildElementFromMedia({ mediaId: asset.id, mediaType: "audio", name: clip.name, duration: whole, startTime: clip.start });
		return { ...element, id: generateUUID(), duration, trimStart, trimEnd: mediaTime({ ticks: whole - trimStart - duration }) } as UploadAudioElement;
	});

	const before = editor.scenes.getActiveScene().tracks;
	const readings = new Set(editor.media.getAssets().flatMap(({ id, name }) => (FILE_NAME.test(name) ? [id] : [])));
	const found = findTrack({ tracks: before.audio, clips: elements, readings });
	const track = found ?? buildEmptyTrack({ id: generateUUID(), type: "audio" });
	const filled: AudioTrack = { ...track, elements: [...track.elements, ...elements].sort((a, b) => a.startTime - b.startTime) };
	const after: SceneTracks = { ...before, audio: found ? before.audio.map((own) => (own.id === found.id ? filled : own)) : [...before.audio, filled] };
	const added = elements.map(({ id }) => ({ trackId: track.id, elementId: id }));
	editor.command.execute({ command: new TracksSnapshotCommand({ before, after, selected: added }), ripple: false });
	return added;
}

const openIds = (editor: EditorCore) => ({ projectId: editor.project.getActive().metadata.id, sceneId: editor.scenes.getActiveScene().id });

/** Reads a text aloud and puts it on an audio track, at the playhead unless `at` (in seconds) says otherwise. */
export async function readTextAloud({
	editor,
	text,
	at,
	sound: ready,
	...options
}: {
	editor: EditorCore;
	text: string;
	at?: number;
	/** When it was made already, to listen to it. */
	sound?: Sound;
} & ReadingOptions): Promise<{ clip: ElementRef; seconds: number }> {
	const start = at === undefined ? editor.playback.getCurrentTime() : mediaTimeFromSeconds({ seconds: Math.max(0, at) });
	const ids = openIds(editor);
	const sound = ready ?? (await speakText({ ...options, text }));
	const [clip] = await addClips({ editor, ...ids, clips: [{ name: clipName(text), start, sound }] });
	return { clip, seconds: secondsOf(sound) };
}

const contentOf = (element: TextElement) => oneLine(String(element.params.content ?? ""));

/** The titles and captions among `chosen`, or every caption that can be seen, in order of time. */
export function textsToRead({ tracks, chosen }: { tracks: SceneTracks; chosen?: readonly ElementRef[] }): TextElement[] {
	const ids = chosen && new Set(chosen.map(({ elementId }) => elementId));
	return tracks.overlay
		.flatMap((track) => (track.type === "text" && (ids || !track.hidden) ? track.elements : []))
		.filter((element) => (ids ? ids.has(element.id) : isCaption(element)) && /[\p{L}\p{N}]/u.test(contentOf(element)))
		.sort((a, b) => a.startTime - b.startTime);
}

export interface TitlesRead {
	clips: ElementRef[];
	/** Read faster, to be done when the next one comes up. */
	faster: number;
	/** Start later than their title, as the one before still needs the time. */
	late: number;
	/** Left out: the voice has nothing to say for them. */
	silent: number;
}

const NOTICED_LATE_SECONDS = 0.1;

/** Reads titles and captions aloud, each at its own time. Without `chosen` it reads the selected ones, or else all captions. */
export async function readTitlesAloud({
	editor,
	chosen = editor.selection.getSelectedElements(),
	rate = 1,
	onProgress = () => {},
	...options
}: { editor: EditorCore; chosen?: readonly ElementRef[] } & ReadingOptions): Promise<TitlesRead> {
	const { tracks } = editor.scenes.getActiveScene();
	const selected = textsToRead({ tracks, chosen });
	const titles = selected.length > 0 ? selected : textsToRead({ tracks });
	if (titles.length === 0) throw new Error("There is no title or caption to read. Select one on the timeline.");
	const ids = openIds(editor);
	const texts = titles.map(contentOf);
	const normal = titles.map(() => rate);

	const sounds = await speakAll({ ...options, texts, rates: normal, onProgress: (share) => onProgress(share * 0.7) });
	const linesOf = () => titles.map((title, index) => ({ start: mediaTimeToSeconds({ time: title.startTime }), seconds: secondsOf(sounds[index]) }));
	const speeds = speedsFor({ lines: linesOf(), rate });
	const rushed = speeds.flatMap((speed, index) => (speed > rate ? [index] : []));
	if (rushed.length > 0) {
		const again = await speakAll({
			...options,
			texts: rushed.map((index) => texts[index]),
			rates: rushed.map((index) => speeds[index]),
			onProgress: (share) => onProgress(0.7 + share * 0.3),
		});
		for (const [at, index] of rushed.entries()) sounds[index] = again[at];
	}

	const lines = linesOf();
	const starts = startsFor({ lines });
	let free = 0;
	const clips = titles.flatMap((title, index): Clip[] => {
		const sound = sounds[index];
		if (sound.samples.length === 0) return [];
		// Whole ticks, so a clip never reaches into the next one by a hair.
		const start = Math.max(starts[index] > lines[index].start ? mediaTimeFromSeconds({ seconds: starts[index] }) : title.startTime, free);
		free = start + mediaTimeFromSeconds({ seconds: secondsOf(sound) });
		return [{ name: clipName(texts[index]), start: mediaTime({ ticks: start }), sound }];
	});
	if (clips.length === 0) throw new Error(NOTHING_SAID);
	return {
		clips: await addClips({ editor, ...ids, clips }),
		faster: rushed.length,
		late: starts.filter((start, index) => sounds[index].samples.length > 0 && start - lines[index].start > NOTICED_LATE_SECONDS).length,
		silent: titles.length - clips.length,
	};
}
