// The networks that tell a subject from its background. They run on this
// computer; the app fetches a file the first time someone uses it.

import type { CutoutModelId } from "./types";

export interface CutoutModel {
	id: CutoutModelId;
	name: string;
	about: string;
	/** On huggingface.co. */
	repo: string;
	megabytes: number;
	licence: string;
	input: string;
	output: string;
	dtype: "fp32" | "fp16";
	/** A square size, or the length of the shorter side with sides in steps of `step`. */
	size: { square: number } | { short: number; step: number };
	mean: readonly [number, number, number];
	deviation: readonly [number, number, number];
	/** Its answers still have to be squeezed into 0 to 1. */
	isRaw: boolean;
	/** Too slow, or too big, without the graphics card. */
	needsGraphicsCard: boolean;
}

export const CUTOUT_MODELS: readonly CutoutModel[] = [
	{
		id: "people",
		name: "People",
		about: "Fast. Hair and moving people.",
		repo: "Xenova/modnet",
		megabytes: 26,
		licence: "Apache-2.0",
		input: "input",
		output: "output",
		dtype: "fp32",
		size: { short: 512, step: 32 },
		mean: [0.5, 0.5, 0.5],
		deviation: [0.5, 0.5, 0.5],
		isRaw: false,
		needsGraphicsCard: false,
	},
	{
		id: "anything",
		name: "Anything",
		about: "Slower. Animals, products, cars.",
		repo: "onnx-community/BiRefNet_lite-ONNX",
		megabytes: 115,
		licence: "MIT",
		input: "input_image",
		output: "output_image",
		dtype: "fp16",
		size: { square: 1024 },
		mean: [0.485, 0.456, 0.406],
		deviation: [0.229, 0.224, 0.225],
		isRaw: true,
		needsGraphicsCard: true,
	},
];

export function getCutoutModel(id: CutoutModelId): CutoutModel {
	const model = CUTOUT_MODELS.find((candidate) => candidate.id === id);
	if (!model) throw new Error(`There is no cut-out called "${id}".`);
	return model;
}

/** The size a picture is looked at in. */
export function modelSize({ size, width, height }: { size: CutoutModel["size"]; width: number; height: number }): { width: number; height: number } {
	if ("square" in size) return { width: size.square, height: size.square };
	const { short, step } = size;
	const scale = short / Math.min(width, height);
	// A panorama would otherwise become very long.
	const fit = (length: number) => Math.min(short * 2, Math.max(step, Math.round((length * scale) / step) * step));
	return { width: fit(width), height: fit(height) };
}
