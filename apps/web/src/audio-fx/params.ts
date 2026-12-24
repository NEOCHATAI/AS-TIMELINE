// The audio settings every video and audio clip has. Each default leaves the
// sound exactly as recorded. This file has no runtime imports from the app, so
// the engine can be tested without it.

import type { ParamDefinition, ParamValue, ParamValues } from "@/params";
import { FADE_CURVES, type FadeCurve } from "./dsp/levels";

const LOW_CUT_OFF = 0;
const HIGH_CUT_OFF = 20_000;

const number = ({
	keyframable = true,
	...param
}: {
	key: string;
	label: string;
	default: number;
	min: number;
	max: number;
	step: number;
	keyframable?: boolean;
	dependencies?: ParamDefinition["dependencies"];
}): ParamDefinition => ({ type: "number", keyframable, ...param });

const toggle = (key: string, label: string): ParamDefinition => ({
	key,
	label,
	type: "boolean",
	default: false,
	keyframable: false,
});

const fadeCurve = (key: string, label: string): ParamDefinition => ({
	key,
	label,
	type: "select",
	default: "smooth" satisfies FadeCurve,
	keyframable: false,
	options: FADE_CURVES,
});

const withGate = [{ param: "audio.gate.enabled", equals: true }];
const withCompressor = [{ param: "audio.compressor.enabled", equals: true }];

export interface AudioFxSection {
	id: string;
	label: string;
	params: ParamDefinition[];
}

export const audioFxSections: AudioFxSection[] = [
	{
		id: "fades",
		label: "Fades & pan",
		params: [
			number({ key: "audio.fadeIn", label: "Fade in", default: 0, min: 0, max: 30, step: 0.05, keyframable: false }),
			fadeCurve("audio.fadeInCurve", "Fade in curve"),
			number({ key: "audio.fadeOut", label: "Fade out", default: 0, min: 0, max: 30, step: 0.05, keyframable: false }),
			fadeCurve("audio.fadeOutCurve", "Fade out curve"),
			number({ key: "audio.pan", label: "Pan", default: 0, min: -100, max: 100, step: 1 }),
			number({ key: "audio.pitch", label: "Pitch", default: 0, min: -24, max: 24, step: 0.1, keyframable: false }),
		],
	},
	{
		id: "cleanup",
		label: "Clean up",
		params: [
			number({ key: "audio.denoise", label: "Noise reduction", default: 0, min: 0, max: 100, step: 1, keyframable: false }),
			toggle("audio.gate.enabled", "Noise gate"),
			number({ key: "audio.gate.threshold", label: "Gate opens at", default: -45, min: -80, max: 0, step: 1, dependencies: withGate }),
			number({ key: "audio.gate.reduction", label: "Gate depth", default: 40, min: 0, max: 80, step: 1, dependencies: withGate }),
			number({ key: "audio.deEsser", label: "De-esser", default: 0, min: 0, max: 100, step: 1 }),
		],
	},
	{
		id: "eq",
		label: "EQ",
		params: [
			number({ key: "audio.lowCut", label: "Low cut", default: LOW_CUT_OFF, min: LOW_CUT_OFF, max: 1000, step: 5 }),
			number({ key: "audio.eq.low", label: "Low", default: 0, min: -24, max: 24, step: 0.5 }),
			number({ key: "audio.eq.mid", label: "Mid", default: 0, min: -24, max: 24, step: 0.5 }),
			number({ key: "audio.eq.midFrequency", label: "Mid frequency", default: 1000, min: 200, max: 8000, step: 10 }),
			number({ key: "audio.eq.high", label: "High", default: 0, min: -24, max: 24, step: 0.5 }),
			number({ key: "audio.highCut", label: "High cut", default: HIGH_CUT_OFF, min: 1000, max: HIGH_CUT_OFF, step: 50 }),
		],
	},
	{
		id: "dynamics",
		label: "Compressor",
		params: [
			toggle("audio.compressor.enabled", "Compressor"),
			number({ key: "audio.compressor.threshold", label: "Threshold", default: -20, min: -60, max: 0, step: 0.5, dependencies: withCompressor }),
			number({ key: "audio.compressor.ratio", label: "Ratio", default: 4, min: 1, max: 20, step: 0.1, dependencies: withCompressor }),
			number({ key: "audio.compressor.attack", label: "Attack (ms)", default: 10, min: 0.1, max: 200, step: 0.1, dependencies: withCompressor }),
			number({ key: "audio.compressor.release", label: "Release (ms)", default: 120, min: 10, max: 1000, step: 5, dependencies: withCompressor }),
			number({ key: "audio.compressor.makeup", label: "Make-up", default: 0, min: 0, max: 24, step: 0.5, dependencies: withCompressor }),
		],
	},
	{
		id: "character",
		label: "Echo, reverb & character",
		params: [
			number({ key: "audio.reverb.mix", label: "Reverb", default: 0, min: 0, max: 100, step: 1 }),
			number({ key: "audio.reverb.size", label: "Room size", default: 40, min: 0, max: 100, step: 1, keyframable: false }),
			number({ key: "audio.reverb.damping", label: "Softness", default: 45, min: 0, max: 100, step: 1, keyframable: false }),
			number({ key: "audio.delay.mix", label: "Echo", default: 0, min: 0, max: 100, step: 1 }),
			number({ key: "audio.delay.time", label: "Echo time (ms)", default: 300, min: 20, max: 2000, step: 5, keyframable: false }),
			number({ key: "audio.delay.feedback", label: "Echo repeats", default: 30, min: 0, max: 90, step: 1, keyframable: false }),
			number({ key: "audio.drive", label: "Drive", default: 0, min: 0, max: 100, step: 1 }),
			number({ key: "audio.robot", label: "Robot", default: 0, min: 0, max: 100, step: 1, keyframable: false }),
		],
	},
];

export const audioFxParams: ParamDefinition[] = audioFxSections.flatMap(
	(section) => section.params,
);

/** Add these to the animation system's known property paths. */
export const AUDIO_FX_KEYFRAME_PATHS = audioFxParams
	.filter((param) => param.keyframable !== false)
	.map((param) => param.key);

const definitionsByKey = new Map(audioFxParams.map((param) => [param.key, param]));

export function isAudioFxKey(key: string): boolean {
	return definitionsByKey.has(key);
}

/** The audio settings among a clip's params, for copying them to another clip. */
export function pickAudioFxParams(params: ParamValues): ParamValues {
	return Object.fromEntries(
		Object.entries(params).filter(([key]) => isAudioFxKey(key)),
	);
}

export function defaultAudioFxParams(): ParamValues {
	return Object.fromEntries(audioFxParams.map(({ key, default: value }) => [key, value]));
}

/** Reads one setting, falling back to its default. */
export type ReadAudioParam = (key: string) => ParamValue;

export function readerForParams(params: ParamValues): ReadAudioParam {
	return (key) => {
		const definition = definitionsByKey.get(key);
		if (!definition) throw new Error(`Unknown audio setting ${key}`);
		const value = params[key];
		return typeof value === typeof definition.default ? value : definition.default;
	};
}

export interface AudioFxSettings {
	fadeIn: number;
	fadeInCurve: FadeCurve;
	fadeOut: number;
	fadeOutCurve: FadeCurve;
	/** -1 to 1. */
	pan: number;
	pitch: number;
	/** The rest of the amounts run 0 to 1. */
	denoise: number;
	gate: { thresholdDb: number; reductionDb: number } | null;
	deEsser: number;
	lowCut: number | null;
	eqLow: number;
	eqMid: number;
	eqMidFrequency: number;
	eqHigh: number;
	highCut: number | null;
	compressor: {
		thresholdDb: number;
		ratio: number;
		attackMs: number;
		releaseMs: number;
		makeupDb: number;
	} | null;
	reverb: { mix: number; size: number; damping: number };
	delay: { mix: number; time: number; feedback: number };
	drive: number;
	robot: number;
}

export function readAudioFx(read: ReadAudioParam): AudioFxSettings {
	const value = (key: string) => read(key) as number;
	const lowCut = value("audio.lowCut");
	const highCut = value("audio.highCut");
	return {
		fadeIn: value("audio.fadeIn"),
		fadeInCurve: read("audio.fadeInCurve") as FadeCurve,
		fadeOut: value("audio.fadeOut"),
		fadeOutCurve: read("audio.fadeOutCurve") as FadeCurve,
		pan: value("audio.pan") / 100,
		pitch: value("audio.pitch"),
		denoise: value("audio.denoise") / 100,
		gate: read("audio.gate.enabled")
			? {
					thresholdDb: value("audio.gate.threshold"),
					reductionDb: value("audio.gate.reduction"),
				}
			: null,
		deEsser: value("audio.deEsser") / 100,
		lowCut: lowCut > LOW_CUT_OFF ? lowCut : null,
		eqLow: value("audio.eq.low"),
		eqMid: value("audio.eq.mid"),
		eqMidFrequency: value("audio.eq.midFrequency"),
		eqHigh: value("audio.eq.high"),
		highCut: highCut < HIGH_CUT_OFF ? highCut : null,
		compressor: read("audio.compressor.enabled")
			? {
					thresholdDb: value("audio.compressor.threshold"),
					ratio: value("audio.compressor.ratio"),
					attackMs: value("audio.compressor.attack"),
					releaseMs: value("audio.compressor.release"),
					makeupDb: value("audio.compressor.makeup"),
				}
			: null,
		reverb: {
			mix: value("audio.reverb.mix") / 100,
			size: value("audio.reverb.size") / 100,
			damping: value("audio.reverb.damping") / 100,
		},
		delay: {
			mix: value("audio.delay.mix") / 100,
			time: value("audio.delay.time") / 1000,
			feedback: value("audio.delay.feedback") / 100,
		},
		drive: value("audio.drive") / 100,
		robot: value("audio.robot") / 100,
	};
}

/** How many kinds of processing are switched on, for the small FX badge. */
export function countActiveAudioFx(params: ParamValues): number {
	const fx = readAudioFx(readerForParams(params));
	return [
		fx.fadeIn > 0 || fx.fadeOut > 0,
		fx.pan !== 0,
		fx.pitch !== 0,
		fx.denoise > 0,
		fx.gate !== null,
		fx.deEsser > 0,
		fx.lowCut !== null || fx.highCut !== null || fx.eqLow !== 0 || fx.eqMid !== 0 || fx.eqHigh !== 0,
		fx.compressor !== null,
		fx.reverb.mix > 0,
		fx.delay.mix > 0,
		fx.drive > 0,
		fx.robot > 0,
	].filter(Boolean).length;
}
