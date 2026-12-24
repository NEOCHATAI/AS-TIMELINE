import { drawLottie, prepareLottie } from "@/lottie/player";
import { lottieFrame, type LottieEnd } from "@/lottie/timing";
import type { GraphicDefinition } from "../types";

export const LOTTIE_GRAPHIC_ID = "lottie";

const read = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** An After Effects animation. Its file travels inside the clip, so projects stay whole. */
export const lottieGraphicDefinition: GraphicDefinition = {
	id: LOTTIE_GRAPHIC_ID,
	name: "Animation",
	keywords: ["lottie", "after effects", "bodymovin"],
	hidden: true,
	params: [
		{
			key: "lottie.end",
			label: "At the end",
			type: "select",
			default: "loop",
			keyframable: false,
			options: [
				{ value: "loop", label: "Start again" },
				{ value: "bounce", label: "Play back and forth" },
				{ value: "hold", label: "Stay on the last frame" },
			],
		},
		{ key: "lottie.speed", label: "Speed", type: "number", default: 100, min: 10, max: 400, step: 5, keyframable: false },
	],
	load: ({ params }) => prepareLottie({ key: String(params["lottie.key"] ?? ""), data: String(params["lottie.data"] ?? "") }),
	prepare: ({ params, seconds }) => ({
		"lottie.key": params["lottie.key"] ?? "",
		// Hundredths of a frame: finer than anyone sees, and it keeps the cache useful.
		"lottie.frame":
			Math.round(
				lottieFrame({
					seconds,
					speed: read(params["lottie.speed"], 100) / 100,
					end: (params["lottie.end"] as LottieEnd | undefined) ?? "loop",
					totalFrames: read(params["lottie.frames"], 0),
					length: read(params["lottie.seconds"], 0),
				}) * 100,
			) / 100,
	}),
	render({ ctx, params, width, height }) {
		const pixelsX = Math.max(1, Math.round(read(params["render.pixelsX"], width)));
		const pixelsY = Math.max(1, Math.round(read(params["render.pixelsY"], height)));
		const picture = drawLottie({
			key: String(params["lottie.key"] ?? ""),
			frame: read(params["lottie.frame"], 0),
			width: Math.min(2048, pixelsX),
			height: Math.min(2048, pixelsY),
		});
		if (picture) ctx.drawImage(picture, 0, 0, width, height);
	},
};
