// Everything the script view, its shortcuts and the AI tools do.

import { BatchCommand } from "@/commands";
import { ReplaceScenesCommand } from "@/commands/scene/replace-scenes";
import { TracksSnapshotCommand } from "@/commands/timeline/tracks-snapshot";
import { closeGaps, type TickRange } from "@/audio-fx/cut-ranges";
import type { EditorCore } from "@/core";
import { chunkWords } from "@/subtitles/chunks";
import { type CaptionLook, insertCaptionChunksAsTextTrack, resolveCaptionLook } from "@/subtitles/insert";
import { isCaption } from "@/subtitles/restyle";
import type { SceneTracks, TextElement, TimelineElement } from "@/timeline";
import { groupWords } from "@/transcription/words";
import { roundMediaTime, TICKS_PER_SECOND } from "@/wasm";
import { respellCaption } from "./captions";
import { SpellWordCommand } from "./commands";
import { cutsFor } from "./cuts";
import { extract, isLocked } from "./extract";
import { type Filler, findFillers } from "./fillers";
import { hasUnheard, scriptWords } from "./timeline-words";
import { transcriptsOf } from "./transcripts";
import type { ScriptWord } from "./types";
import { type Searchable, searchWords, toSearchable } from "./view";

export { transcribeScript } from "./listen";

const LONGEST_WORD = 200;

export function ticksPerFrameOf({ editor }: { editor: EditorCore }): number {
	const { numerator, denominator } = editor.project.getActive().settings.fps;
	return (TICKS_PER_SECOND * denominator) / numerator;
}

/** What is said on the open timeline, in order, with the words that were cut marked. */
export function getScriptWords({ editor }: { editor: EditorCore }): ScriptWord[] {
	return scriptWords({
		tracks: editor.scenes.getActiveScene().tracks,
		mediaAssets: editor.media.getAssets(),
		transcripts: transcriptsOf(editor.project.getActive()),
		ticksPerFrame: ticksPerFrameOf({ editor }),
	});
}

export interface CutResult {
	words: number;
	/** How much shorter the timeline is. */
	seconds: number;
}

/** Takes words out of the video and closes the gaps on all tracks, as one undo step. */
export function cutWords({ editor, keys }: { editor: EditorCore; keys: readonly string[] }): CutResult {
	return cutGroups({ editor, groups: [keys] });
}

function cutGroups({ editor, groups }: { editor: EditorCore; groups: readonly (readonly string[])[] }): CutResult {
	const words = getScriptWords({ editor });
	const wanted = new Set(groups.flat());
	const chosen = words.filter(({ key, isCut }) => !isCut && wanted.has(key));
	if (wanted.size === 0) throw new Error("Select the words to cut first.");
	if (chosen.length < wanted.size) throw new Error("Some of those words are not on the timeline any more. Select them again.");
	const ticksPerFrame = ticksPerFrameOf({ editor });
	const cuts = groups.flatMap((keys) => cutsFor({ words, keys: new Set(keys), ticksPerFrame }));
	const seconds = cutTime({ editor, cuts, words, clipIds: new Set(chosen.map(({ clipId }) => clipId)) });
	return { words: chosen.filter(({ text }) => text).length, seconds };
}

function cutTime({ editor, cuts, words, clipIds }: { editor: EditorCore; cuts: readonly TickRange[]; words: readonly ScriptWord[]; clipIds: ReadonlySet<string> }): number {
	const scene = editor.scenes.getActiveScene();
	const all = [scene.tracks.main, ...scene.tracks.overlay, ...scene.tracks.audio];
	if (all.some((track) => isLocked(track) && track.elements.some(({ id }) => clipIds.has(id)))) {
		throw new Error("These words are on a locked track. Unlock it first.");
	}
	const changed = extract({
		tracks: scene.tracks,
		bookmarks: scene.bookmarks,
		cuts,
		words,
		mediaAssets: editor.media.getAssets(),
		transcripts: transcriptsOf(editor.project.getActive()),
	});
	const before = editor.scenes.getScenes();
	const after = before.map((other) => (other.id === scene.id ? { ...other, ...changed } : other));
	const left = new Set([changed.tracks.main, ...changed.tracks.overlay, ...changed.tracks.audio].flatMap(({ elements }) => (elements as TimelineElement[]).map(({ id }) => id)));
	const selected = editor.selection.getSelectedElements().filter(({ elementId }) => left.has(elementId));
	const length = editor.timeline.getTotalDuration();
	const playhead = editor.playback.getCurrentTime();
	const inOrder = [...cuts].sort((a, b) => a.start - b.start);
	editor.command.execute({ command: new ReplaceScenesCommand({ before, after, selected }), ripple: false });
	const moved = roundMediaTime({ time: closeGaps(playhead, inOrder) });
	if (moved !== playhead) editor.playback.seek({ time: moved });
	return (length - editor.timeline.getTotalDuration()) / TICKS_PER_SECOND;
}

const mapCaptions = ({ tracks, change }: { tracks: SceneTracks; change: (caption: TextElement) => TextElement }): SceneTracks => ({
	...tracks,
	overlay: tracks.overlay.map((track) => {
		if (track.type !== "text" || isLocked(track)) return track;
		const elements = track.elements.map((element) => (isCaption(element) ? change(element) : element));
		return elements.every((element, index) => element === track.elements[index]) ? track : { ...track, elements };
	}),
});

/** Spells a word another way, in the script and in the captions. The video stays as it is. */
export function correctWord({ editor, key, text }: { editor: EditorCore; key: string; text: string }): void {
	const word = getScriptWords({ editor }).find((candidate) => candidate.key === key);
	if (!word) throw new Error("That word is not on the timeline any more.");
	spellWords({ editor, chosen: [word], text });
}

function spellWords({ editor, chosen, text }: { editor: EditorCore; chosen: readonly ScriptWord[]; text: string }): void {
	const spelled = text.replace(/\s+/g, " ").trim();
	if (!spelled) throw new Error("Type the word. To take it out of the video, select it and press Delete.");
	if (spelled.length > LONGEST_WORD) throw new Error("That is too long for one word.");
	const words = getScriptWords({ editor });
	const changing = chosen.filter((word) => word.text !== spelled);
	if (changing.length === 0) return;
	const from = new Map(changing.map((word) => [`${word.mediaId}@${word.at}`, word]));
	// The same moment of a recording can be on the timeline more than once.
	const heard = words.filter(({ mediaId, at, isCut }) => !isCut && from.has(`${mediaId}@${at}`));
	const before = editor.scenes.getActiveScene().tracks;
	const after = mapCaptions({
		tracks: before,
		change: (caption) => heard.reduce((changed, { text: old, start, end }) => respellCaption({ caption: changed, from: old, to: spelled, start, end }), caption),
	});
	const isSame = after.overlay.every((track, index) => track === before.overlay[index]);
	editor.command.execute({
		command: new BatchCommand([
			...[...from.values()].map(({ mediaId, at }) => new SpellWordCommand({ mediaId, at, text: spelled })),
			...(isSame ? [] : [new TracksSnapshotCommand({ before, after })]),
		]),
		ripple: false,
	});
}

const inSeconds = (ticks: number) => Math.round((ticks / TICKS_PER_SECOND) * 100) / 100;

export interface ScriptSentence {
	start: number;
	end: number;
	/** "[sound]" stands for a sound without a word. */
	text: string;
}

/** What is said on the open timeline now, sentence by sentence, with times in seconds. */
export function readScript({ editor }: { editor: EditorCore }): { sentences: ScriptSentence[]; hasUnheardClips: boolean } {
	const words = getScriptWords({ editor }).filter(({ isCut }) => !isCut);
	const timed = words.map(({ text, start, end }) => ({ text: text || "[sound]", start: start / TICKS_PER_SECOND, end: end / TICKS_PER_SECOND }));
	return {
		sentences: groupWords({ words: timed }).map(({ text, start, end }) => ({ text, start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100 })),
		hasUnheardClips: hasUnheard({ tracks: editor.scenes.getActiveScene().tracks, mediaAssets: editor.media.getAssets(), transcripts: transcriptsOf(editor.project.getActive()) }),
	};
}

/** Words quoted from the script. `at` is about when they are said, in seconds, for words said more than once. */
export interface Quote {
	text: string;
	at?: number;
}

function findQuote({ words, quote: { text, at }, script }: { words: readonly ScriptWord[]; quote: Quote; script: Searchable }): ScriptWord[][] {
	const found = searchWords({ script, query: text, isWhole: true }).map(([first, last]) => words.slice(first, last + 1).filter(({ isCut }) => !isCut));
	if (found.length === 0) throw new Error(`“${text}” is not said on the timeline. Quote the script exactly.`);
	if (at === undefined) return found;
	const distance = (match: readonly ScriptWord[]) => Math.abs(match[0].start / TICKS_PER_SECOND - at);
	return [found.reduce((a, b) => (distance(b) < distance(a) ? b : a))];
}

/** Cuts quoted words out of the video and closes the gaps, as one undo step. */
export function cutQuotes({ editor, quotes }: { editor: EditorCore; quotes: readonly Quote[] }): CutResult {
	const words = getScriptWords({ editor });
	const script = toSearchable(words);
	const groups = quotes.map((quote) => {
		const found = findQuote({ words, quote, script });
		if (found.length > 1) {
			const times = found.map(([first]) => inSeconds(first.start)).join(", ");
			throw new Error(`“${quote.text}” is said ${found.length} times: at ${times} s. Say which one with a time.`);
		}
		return found[0].map(({ key }) => key);
	});
	return cutGroups({ editor, groups });
}

/** Spells a quoted word another way wherever it is said, or only the one nearest to `at`. Returns how many. */
export function correctQuote({ editor, quote, text }: { editor: EditorCore; quote: Quote; text: string }): number {
	const words = getScriptWords({ editor });
	const found = findQuote({ words, quote, script: toSearchable(words) });
	if (found.some(({ length }) => length > 1)) throw new Error("Correct one word at a time.");
	spellWords({ editor, chosen: found.flat(), text });
	return found.length;
}

export function listFillers({ editor, withPhrases }: { editor: EditorCore; withPhrases?: boolean }): Filler[] {
	const transcripts = transcriptsOf(editor.project.getActive());
	return findFillers({ words: getScriptWords({ editor }), language: ({ mediaId }) => transcripts[mediaId]?.language ?? "auto", withPhrases });
}

/** Cuts filler words, by the ids `listFillers` gave them, as one undo step. */
export function cutFillers({ editor, ids, withPhrases }: { editor: EditorCore; ids?: readonly string[]; withPhrases?: boolean }): CutResult & { fillers: number } {
	const all = listFillers({ editor, withPhrases: withPhrases || ids !== undefined });
	const wanted = ids && new Set(ids);
	const chosen = all.filter(({ id, isMaybe }) => (wanted ? wanted.has(id) : !isMaybe));
	if (chosen.length === 0) throw new Error(wanted ? "Those are not on the timeline any more. Look for filler words again." : "No filler words found.");
	return { ...cutGroups({ editor, groups: chosen.map(({ keys }) => keys) }), fillers: chosen.length };
}

/** Makes captions from the script, with the spelling corrected there. Returns the new track. */
export function captionsFromScript({ editor, look }: { editor: EditorCore; look: CaptionLook }): string {
	const words = getScriptWords({ editor }).filter(({ isCut, text }) => !isCut && text);
	if (words.length === 0) throw new Error("There is no script yet. Make one first.");
	const { maxChars, maxLines } = resolveCaptionLook({ look, canvas: editor.project.getActive().settings.canvasSize });
	const timed = words.map(({ text, start, end }) => ({ text, start: start / TICKS_PER_SECOND, end: end / TICKS_PER_SECOND }));
	const trackId = insertCaptionChunksAsTextTrack({ editor, captions: chunkWords({ words: timed, maxChars, maxLines }), look });
	if (!trackId) throw new Error("No captions were made.");
	return trackId;
}
