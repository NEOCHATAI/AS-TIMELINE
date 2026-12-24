import type { TranscriptionLanguage } from "@/transcription/types";

/** From one second to another. */
export type Stretch = readonly [from: number, to: number];

/** A word of a recording, with times in seconds of its file. */
export interface SpokenWord {
	/** Empty for a sound without a word: often an "um" the speech engine left out. */
	text: string;
	start: number;
	end: number;
	/** The quiet on both sides of it, where a cut isn't heard. */
	before: Stretch;
	after: Stretch;
}

/** What is said in one media file. Trims, splits and speed changes don't touch it. */
export interface MediaTranscript {
	language: TranscriptionLanguage;
	/** In the order they are said. */
	words: SpokenWord[];
	/** The parts of the file that were listened to. */
	heard: Stretch[];
}

/** By media id. */
export type Transcripts = Readonly<Record<string, MediaTranscript>>;

declare module "@/project/types" {
	interface TProject {
		/** What is said in the project's media files, once they have been listened to. */
		transcripts?: Transcripts;
	}
}

/** A word at its place on the timeline. Times are in ticks. */
export interface ScriptWord {
	/** Stays the same while its clip and its place in the recording do. */
	key: string;
	/** The clip on this timeline it is heard in. Empty for words that were cut. */
	clipId: string;
	mediaId: string;
	/** Seconds into the recording: with the media id, this finds it in the transcript. */
	at: number;
	text: string;
	start: number;
	end: number;
	/** Where to cut to take out this word, or a row of words between two of them. */
	cutStart: number;
	cutEnd: number;
	/** No longer on the timeline. `start` is then where it was. */
	isCut: boolean;
}
