// One-click voices. A preset replaces a clip's cleanup, tone, dynamics and
// character settings and leaves its volume, fades and pan alone.

import type { ParamValues } from "@/params";
import { audioFxSections } from "./params";

export interface VoicePreset {
	id: string;
	label: string;
	description: string;
	params: ParamValues;
}

const compressor = (threshold: number, ratio: number, makeup: number): ParamValues => ({
	"audio.compressor.enabled": true,
	"audio.compressor.threshold": threshold,
	"audio.compressor.ratio": ratio,
	"audio.compressor.makeup": makeup,
});

const reverb = (mix: number, size: number, damping: number): ParamValues => ({
	"audio.reverb.mix": mix,
	"audio.reverb.size": size,
	"audio.reverb.damping": damping,
});

export const voicePresets: VoicePreset[] = [
	{
		id: "original",
		label: "Original",
		description: "Exactly as recorded",
		params: {},
	},
	{
		id: "clean",
		label: "Clean voice",
		description: "Removes hiss and rumble, evens out the level",
		params: {
			"audio.denoise": 70,
			"audio.lowCut": 80,
			"audio.eq.low": -1.5,
			"audio.eq.mid": 2,
			"audio.eq.midFrequency": 3000,
			"audio.deEsser": 30,
			...compressor(-22, 2.5, 3),
		},
	},
	{
		id: "podcast",
		label: "Podcast",
		description: "Warm, close and steady",
		params: {
			"audio.denoise": 50,
			"audio.lowCut": 70,
			"audio.eq.low": 3,
			"audio.eq.mid": 2.5,
			"audio.eq.midFrequency": 3500,
			"audio.eq.high": 1.5,
			"audio.deEsser": 45,
			...compressor(-26, 4, 6),
		},
	},
	{
		id: "radio",
		label: "Radio host",
		description: "Loud, bright and punchy",
		params: {
			"audio.lowCut": 90,
			"audio.eq.low": 4,
			"audio.eq.mid": 3,
			"audio.eq.midFrequency": 2800,
			"audio.eq.high": 3,
			"audio.deEsser": 50,
			"audio.drive": 12,
			"audio.compressor.attack": 3,
			"audio.compressor.release": 80,
			...compressor(-30, 8, 9),
		},
	},
	{
		id: "phone",
		label: "Phone call",
		description: "Thin and narrow, like the other end of a call",
		params: {
			"audio.lowCut": 400,
			"audio.highCut": 3200,
			"audio.eq.mid": 6,
			"audio.eq.midFrequency": 1700,
			"audio.drive": 25,
			...compressor(-28, 6, 5),
		},
	},
	{
		id: "old-radio",
		label: "Old radio",
		description: "Crackly speaker from decades ago",
		params: {
			"audio.lowCut": 300,
			"audio.highCut": 4500,
			"audio.eq.mid": 5,
			"audio.eq.midFrequency": 1200,
			"audio.drive": 45,
			...compressor(-30, 8, 4),
		},
	},
	{
		id: "deep",
		label: "Deep",
		description: "Lower and bigger, like a film trailer",
		params: {
			"audio.pitch": -4,
			"audio.eq.low": 4,
			"audio.eq.high": -1,
			...compressor(-24, 4, 5),
			...reverb(8, 35, 60),
		},
	},
	{
		id: "chipmunk",
		label: "Chipmunk",
		description: "High and squeaky",
		params: { "audio.pitch": 7, "audio.lowCut": 150 },
	},
	{
		id: "monster",
		label: "Monster",
		description: "Very low and growling",
		params: {
			"audio.pitch": -9,
			"audio.eq.low": 6,
			"audio.drive": 35,
			...reverb(12, 45, 55),
		},
	},
	{
		id: "robot",
		label: "Robot",
		description: "Flat, metallic voice",
		params: {
			"audio.robot": 100,
			"audio.lowCut": 120,
			"audio.delay.mix": 15,
			"audio.delay.time": 25,
			"audio.delay.feedback": 40,
			...compressor(-24, 4, 4),
		},
	},
	{
		id: "room",
		label: "Small room",
		description: "A little natural space",
		params: reverb(18, 20, 55),
	},
	{
		id: "echo-hall",
		label: "Echo hall",
		description: "A large hall with a long tail",
		params: {
			...reverb(45, 85, 30),
			"audio.delay.mix": 20,
			"audio.delay.time": 320,
			"audio.delay.feedback": 35,
		},
	},
	{
		id: "megaphone",
		label: "Megaphone",
		description: "Shouting through a horn",
		params: {
			"audio.lowCut": 500,
			"audio.highCut": 5000,
			"audio.eq.mid": 8,
			"audio.eq.midFrequency": 2000,
			"audio.drive": 60,
			"audio.delay.mix": 12,
			"audio.delay.time": 120,
			"audio.delay.feedback": 15,
			...compressor(-24, 10, 3),
		},
	},
	{
		id: "next-room",
		label: "Next room",
		description: "Muffled, through a wall",
		params: { "audio.highCut": 1000, "audio.eq.low": 3, ...reverb(15, 25, 80) },
	},
];

const untouched = new Set(["audio.fadeIn", "audio.fadeInCurve", "audio.fadeOut", "audio.fadeOutCurve", "audio.pan"]);

const presetParams = audioFxSections
	.flatMap((section) => section.params)
	.filter((param) => !untouched.has(param.key));

/** Every setting a preset controls, with its value under this preset. */
export function voicePresetParams(preset: VoicePreset): ParamValues {
	return Object.fromEntries(
		presetParams.map((param) => [param.key, preset.params[param.key] ?? param.default]),
	);
}

export function findVoicePreset(id: string): VoicePreset | undefined {
	return voicePresets.find((preset) => preset.id === id);
}

/** The preset a clip's settings match exactly, if any. */
export function matchVoicePreset(params: ParamValues): VoicePreset | undefined {
	return voicePresets.find((preset) =>
		presetParams.every(
			(param) =>
				(params[param.key] ?? param.default) === (preset.params[param.key] ?? param.default),
		),
	);
}
