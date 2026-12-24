// Which word of a caption is being spoken, and what that does to it.

import type { ParamValues } from "@/params";

export type KaraokeMode = "none" | "color" | "fill" | "box" | "pop" | "reveal";

export interface WordTiming {
	/** Seconds from the start of the caption. */
	start: number;
	end: number;
}

const MAX_WORDS = 400;
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Stored as "start-end start-end ..." so it stays short and readable in a project file. */
export function formatWordTimings(timings: readonly WordTiming[]): string {
	return timings.map(({ start, end }) => `${round(start)}-${round(end)}`).join(" ");
}

export function parseWordTimings(value: unknown): WordTiming[] {
	if (typeof value !== "string" || !value) return [];
	const timings: WordTiming[] = [];
	for (const part of value.split(" ").slice(0, MAX_WORDS)) {
		const [start, end] = part.split("-").map(Number);
		if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
		timings.push({ start, end });
	}
	return timings;
}

/** Shares a stretch of time between words by how long each takes to say. */
export function spreadWordTimings({ words, duration, start = 0 }: { words: readonly string[]; duration: number; start?: number }): WordTiming[] {
	const weights = words.map((word) => Math.max(1, word.replace(/[^\p{L}\p{N}]/gu, "").length) + 1.5);
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	let at = start;
	return weights.map((weight) => {
		const from = at;
		at += (weight / total) * duration;
		return { start: round(from), end: round(at) };
	});
}

export interface KaraokeSettings {
	mode: KaraokeMode;
	color: string;
	boxColor: string;
	timings: WordTiming[];
}

const MODES: readonly KaraokeMode[] = ["color", "fill", "box", "pop", "reveal"];

export function readKaraoke({ params }: { params: ParamValues }): KaraokeSettings | null {
	const mode = MODES.find((candidate) => candidate === params.karaoke);
	if (!mode) return null;
	return {
		mode,
		color: typeof params["karaoke.color"] === "string" ? params["karaoke.color"] : "#ffd60a",
		boxColor: typeof params["karaoke.boxColor"] === "string" ? params["karaoke.boxColor"] : "#7c3aed",
		timings: parseWordTimings(params["karaoke.timing"]),
	};
}

export interface KaraokeMoment {
	/** The word being spoken, or the last one spoken. -1 before the first. */
	word: number;
	/** How much of it has been said, 0-1. */
	said: number;
	/** 0-1 over the first moments of the word: 1 once it has settled. */
	arrived: number;
}

const ARRIVE_SECONDS = 0.14;

export function karaokeAt({ timings, seconds }: { timings: readonly WordTiming[]; seconds: number }): KaraokeMoment {
	let word = -1;
	for (let index = 0; index < timings.length && timings[index].start <= seconds; index++) word = index;
	if (word === -1) return { word, said: 0, arrived: 1 };
	const { start, end } = timings[word];
	return {
		word,
		said: end > start ? Math.min(1, (seconds - start) / (end - start)) : 1,
		arrived: Math.min(1, (seconds - start) / ARRIVE_SECONDS),
	};
}
