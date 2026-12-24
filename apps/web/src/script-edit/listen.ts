// Listens to what is said on the timeline, one media file at a time, and keeps
// the words with the project. Parts of a file that were heard before are skipped.

import { analyze } from "@/audio-analysis/analyze";
import { autoThresholdDb, levelEnvelope } from "@/audio-analysis/silence";
import { gainToDb } from "@/audio-fx/dsp/levels";
import { buildMixPlan } from "@/audio-fx/engine/plan";
import { renderSignal } from "@/audio-fx/engine/scene-audio";
import type { EditorCore } from "@/core";
import type { MediaAsset } from "@/media/types";
import { TranscriptionCancelledError, transcriptionService } from "@/services/transcription/service";
import type { SceneTracks } from "@/timeline";
import { DEFAULT_TRANSCRIPTION_SAMPLE_RATE } from "@/transcription/audio";
import type { TranscriptionLanguage, TranscriptionModelId, TranscriptionWord } from "@/transcription/types";
import { mediaTimeFromSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { saveTranscript } from "./commands";
import { fitWords } from "./fit-words";
import { usedStretches } from "./timeline-words";
import { addHeard, missingStretches, transcriptsOf } from "./transcripts";
import type { SpokenWord, Stretch } from "./types";

const RATE = DEFAULT_TRANSCRIPTION_SAMPLE_RATE;
/** Long recordings are heard in blocks: less memory, and the text appears as it goes. */
const BLOCK_SECONDS = 300;
/** A block ends at the longest pause in its last part, never inside a word. */
const PAUSE_SEARCH_SECONDS = 15;
/** Heard around a part of a file, so a word at its edge is heard whole. */
const CONTEXT_SECONDS = 1;
/** Quieter than this all the way through, there is nobody talking. */
const SILENT_DB = -55;
const MUSIC_SAMPLE_SECONDS = 20;
/** The same limit auto duck uses to tell music from a voice. */
const SPEECH_SCORE = 0.4;

export interface ListenProgress {
	message: string;
	/** 0 to 1. */
	share: number;
}

export interface ListenResult {
	/** Words found this time. */
	words: number;
	/** Files that sound like music and were left out. */
	music: string[];
}

/** Where the sound and the words come from. Tests bring their own. */
export interface Ears {
	/** Mono sound of part of a file, at the rate speech recognition wants. */
	read(options: { asset: MediaAsset; from: number; to: number }): Promise<Float32Array>;
	recognise(options: {
		samples: Float32Array;
		language: TranscriptionLanguage;
		modelId?: TranscriptionModelId;
		onProgress: (progress: ListenProgress) => void;
		signal?: AbortSignal;
	}): Promise<TranscriptionWord[]>;
	/** 0 is music or noise, 1 is a voice. */
	speechScore(samples: Float32Array): Promise<number>;
}

const realEars: Ears = {
	async read({ asset, from, to }) {
		const plan = buildMixPlan({ tracks: onlyThis(asset), mediaAssets: [asset] });
		const { channels } = await renderSignal({ plan, start: from, end: to, sampleRate: RATE, channels: 1 });
		return channels[0];
	},
	async recognise({ samples, language, modelId, onProgress, signal }) {
		const { segments } = await transcriptionService.transcribe({
			audioData: samples,
			language,
			modelId,
			signal,
			onProgress: ({ status, progress }) =>
				onProgress(status === "loading-model" ? { message: "Getting the speech model ready", share: 0 } : { message: "Listening", share: progress / 100 }),
		});
		return segments.flatMap(({ words }) => words ?? []);
	},
	async speechScore(samples) {
		const scores = await analyze("speech", { channels: [samples], sampleRate: RATE }, {}, { giveAway: true });
		return scores.reduce((sum, score) => sum + score, 0) / Math.max(1, scores.length);
	},
};

/** A timeline with nothing but one file on it, from its first second to its last. */
function onlyThis({ id, name, duration = 0 }: MediaAsset): SceneTracks {
	const track = { name: "", muted: false, hidden: false };
	return {
		overlay: [],
		main: { ...track, id: "main", type: "video", elements: [] },
		audio: [{
			...track,
			id: "voice",
			type: "audio",
			elements: [{
				id: "voice",
				type: "audio",
				sourceType: "upload",
				name,
				mediaId: id,
				startTime: ZERO_MEDIA_TIME,
				duration: mediaTimeFromSeconds({ seconds: duration }),
				trimStart: ZERO_MEDIA_TIME,
				trimEnd: ZERO_MEDIA_TIME,
				params: {},
			}],
		}],
	};
}

/** The middle of the longest pause near the end of a block, in seconds from its start. */
export function findBlockEnd({ samples, sampleRate }: { samples: Float32Array; sampleRate: number }): number {
	const levels = levelEnvelope({ channels: [samples], sampleRate });
	const threshold = autoThresholdDb(levels);
	const from = Math.max(1, Math.floor(levels.length / 2), levels.length - PAUSE_SEARCH_SECONDS * 100);
	let best = { start: levels.length, length: 0 };
	let quietest = from;
	for (let index = from, start = from; index < levels.length; index++) {
		if (levels[index] < levels[quietest]) quietest = index;
		if (gainToDb(levels[index]) >= threshold) start = index + 1;
		else if (index + 1 - start > best.length) best = { start, length: index + 1 - start };
	}
	return best.length > 0 ? (best.start + best.length / 2) / 100 : quietest / 100;
}

const isSilent = (samples: Float32Array) => levelEnvelope({ channels: [samples], sampleRate: RATE }).every((level) => gainToDb(level) < SILENT_DB);

const shiftWords = ({ words, by }: { words: readonly SpokenWord[]; by: number }): SpokenWord[] => {
	const shift = (seconds: number) => Math.round((seconds + by) * 1000) / 1000;
	return words.map(({ text, start, end, before, after }) => ({
		text,
		start: shift(start),
		end: shift(end),
		before: [shift(before[0]), shift(before[1])],
		after: [shift(after[0]), shift(after[1])],
	}));
};

async function isMusic({ asset, duration, ears }: { asset: MediaAsset; duration: number; ears: Ears }): Promise<boolean> {
	// Pictures with sound are nearly always people; songs come as audio files.
	if (asset.type !== "audio") return false;
	const reach = Math.min(MUSIC_SAMPLE_SECONDS, duration) / 2;
	for (const place of duration > MUSIC_SAMPLE_SECONDS * 3 ? [0.5, 0.2, 0.8] : [0.5]) {
		const middle = Math.min(duration - reach, Math.max(reach, duration * place));
		if ((await ears.speechScore(await ears.read({ asset, from: middle - reach, to: middle + reach }))) >= SPEECH_SCORE) return false;
	}
	return true;
}

/**
 * Writes down everything said on the open timeline that wasn't written down yet.
 * It is stored with each media file, so moving, trimming and cutting clips later
 * needs no new listening.
 */
export async function transcribeScript({
	editor,
	language = "en",
	modelId,
	again = false,
	withMusic = again,
	onProgress = () => {},
	signal,
	ears = realEars,
}: {
	editor: EditorCore;
	language?: TranscriptionLanguage;
	modelId?: TranscriptionModelId;
	/** Listen to all of it once more. Corrected words are lost. */
	again?: boolean;
	/** Also listen to files that sound like music, or had no words the last time. */
	withMusic?: boolean;
	onProgress?: (progress: ListenProgress) => void;
	signal?: AbortSignal;
	ears?: Ears;
}): Promise<ListenResult> {
	const project = editor.project.getActive();
	const projectId = project.metadata.id;
	const checkStopped = () => {
		if (signal?.aborted || editor.project.getActiveOrNull()?.metadata.id !== projectId) throw new TranscriptionCancelledError();
	};
	const media = new Map(editor.media.getAssets().map((asset) => [asset.id, asset]));
	const used = usedStretches({ tracks: editor.scenes.getActiveScene().tracks, media });
	if (used.size === 0) throw new Error("Nothing on the timeline has sound. Add a clip with someone talking first.");

	const jobs = [...used].flatMap(([mediaId, stretches]) => {
		const asset = media.get(mediaId);
		if (!asset) return [];
		const duration = asset.duration || Math.max(...stretches.map(([, to]) => to));
		const known = transcriptsOf(project)[mediaId];
		const heard = !known || again || (withMusic && known.words.length === 0) ? [] : known.heard;
		const missing = missingStretches({ used: stretches, heard, duration });
		return missing.length > 0 ? [{ asset: { ...asset, duration }, duration, missing }] : [];
	});
	const total = jobs.reduce((sum, { missing }) => sum + missing.reduce((all, [from, to]) => all + to - from, 0), 0);
	const result: ListenResult = { words: 0, music: [] };
	let done = 0;

	for (const { asset, duration, missing } of jobs) {
		const save = ({ words, stretch }: { words: readonly SpokenWord[]; stretch: Stretch }) => {
			checkStopped();
			const before = transcriptsOf(editor.project.getActive())[asset.id];
			const transcript = addHeard({ transcript: before, language, words, stretch });
			saveTranscript({ editor, mediaId: asset.id, transcript });
		};
		checkStopped();
		onProgress({ message: `Opening ${asset.name}`, share: done / total });
		if (!withMusic && (await isMusic({ asset, duration, ears }))) {
			save({ words: [], stretch: [0, duration] });
			result.music.push(asset.name);
			done += missing.reduce((all, [from, to]) => all + to - from, 0);
			continue;
		}
		for (const [from, to] of missing) {
			for (let at = from; at < to; ) {
				checkStopped();
				const isLast = to - at <= BLOCK_SECONDS;
				// Only at the edges of what is new: blocks meet in a pause.
				const readFrom = at === from ? Math.max(0, from - CONTEXT_SECONDS) : at;
				const readTo = isLast ? Math.min(duration, to + CONTEXT_SECONDS) : at + BLOCK_SECONDS;
				const sound = await ears.read({ asset, from: readFrom, to: readTo });
				checkStopped();
				const end = isLast ? to : readFrom + findBlockEnd({ samples: sound, sampleRate: RATE });
				const samples = isLast ? sound : sound.slice(0, Math.round((end - readFrom) * RATE));
				const heard = isSilent(samples)
					? []
					: await ears.recognise({
							samples,
							language,
							modelId,
							signal,
							onProgress: ({ message, share }) => onProgress({ message, share: (done + share * (end - at)) / total }),
						});
				const words = shiftWords({ words: fitWords({ words: heard, samples, sampleRate: RATE }), by: readFrom });
				save({ words, stretch: [at, end] });
				result.words += words.filter(({ text, start, end: until }) => text && (start + until) / 2 >= at && (start + until) / 2 < end).length;
				done += end - at;
				at = end;
				onProgress({ message: "Listening", share: done / total });
			}
		}
	}
	return result;
}
