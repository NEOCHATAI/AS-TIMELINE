// Moving thumbnails of the templates. Coloured cards stand for the person's clips,
// with the real cuts, places, movement and titles.

import { hasMotion, resolveMotion } from "@/motion/resolve-motion";
import { STILL } from "@/motion/types";
import type { PaintFrame } from "@/titles/components/animated-preview";
import { paintTitle } from "@/titles/paint";
import type { CanvasSize, TitleClip } from "@/titles/types";
import { fitViewBox } from "@/titles/view-box";
import { TICKS_PER_SECOND } from "@/wasm";
import type { Plan, PlanClip, TemplateMedia } from "./types";

const COLORS = [
	["#ff9a76", "#c2477a"],
	["#6bc5f8", "#3154b8"],
	["#ffd36e", "#e0683c"],
	["#7be0b0", "#1f7a78"],
	["#c39bff", "#5a3cc4"],
	["#f7a1c4", "#8c3d8f"],
] as const;

/** Clips that aren't there yet. Different shapes, as people's clips have. */
export function sampleMedia({ count }: { count: number }): TemplateMedia[] {
	return Array.from({ length: count }, (_, index) => ({ id: `sample-${index}`, type: "image", name: "", ...(index % 3 === 2 ? { width: 900, height: 1200 } : { width: 1600, height: 900 }) }));
}

const number = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

function paintClip({ ctx, clip, canvas, seconds }: { ctx: CanvasRenderingContext2D; clip: PlanClip; canvas: CanvasSize; seconds: number }): void {
	const { params, media, mask } = clip;
	const width = media.width || canvas.width;
	const height = media.height || canvas.height;
	const contain = Math.min(canvas.width / width, canvas.height / height);
	const [shownWidth, shownHeight] = [width * contain, height * contain];
	const local = seconds - clip.start;
	const motion = hasMotion({ params }) ? resolveMotion({ params, localTime: local * TICKS_PER_SECOND, duration: clip.seconds * TICKS_PER_SECOND }) : STILL;
	const arriving = clip.transitionIn ? Math.min(1, local / clip.transitionIn.seconds) : 1;

	ctx.save();
	ctx.globalAlpha = Math.max(0, Math.min(1, motion.opacity)) * arriving;
	ctx.translate(canvas.width / 2 + number(params["transform.positionX"], 0) + motion.dx * canvas.width, canvas.height / 2 + number(params["transform.positionY"], 0) + motion.dy * canvas.height);
	ctx.rotate(((number(params["transform.rotate"], 0) + motion.rotate) * Math.PI) / 180);
	ctx.scale(number(params["transform.scaleX"], 1) * motion.scale * motion.scaleX, number(params["transform.scaleY"], 1) * motion.scale * motion.scaleY);
	const part = { width: shownWidth * number(mask?.params.width, 1), height: shownHeight * number(mask?.params.height, 1) };
	const edge = mask ? number(mask.params.strokeWidth, 0) / number(params["transform.scaleX"], 1) : 0;
	ctx.beginPath();
	ctx.rect(-part.width / 2, -part.height / 2, part.width, part.height);
	ctx.clip();

	const index = Number(media.id.split("-")[1]) || 0;
	const [light, dark] = COLORS[index % COLORS.length];
	const sky = ctx.createLinearGradient(0, -shownHeight / 2, shownWidth * 0.2, shownHeight / 2);
	sky.addColorStop(0, light);
	sky.addColorStop(1, dark);
	ctx.fillStyle = sky;
	ctx.fillRect(-shownWidth / 2, -shownHeight / 2, shownWidth, shownHeight);
	const isBackdrop = clip.effects.some(({ type, params: { intensity } }) => type === "blur" && number(intensity, 0) > 50);
	if (isBackdrop) {
		ctx.fillStyle = "rgba(8,10,18,0.5)";
		ctx.fillRect(-shownWidth / 2, -shownHeight / 2, shownWidth, shownHeight);
	} else {
		// A sun and a hill make the movement visible.
		ctx.fillStyle = "rgba(255,255,255,0.55)";
		ctx.beginPath();
		ctx.arc(shownWidth * (index % 2 === 0 ? 0.2 : -0.18), -shownHeight * 0.16, shownHeight * 0.09, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(10,14,30,0.28)";
		ctx.beginPath();
		ctx.ellipse(shownWidth * (index % 2 === 0 ? -0.15 : 0.2), shownHeight * 0.56, shownWidth * 0.55, shownHeight * 0.38, 0, 0, Math.PI * 2);
		ctx.fill();
	}
	if (edge > 0) {
		// Half of it is cut off by the clip.
		ctx.strokeStyle = String(mask?.params.strokeColor ?? "#ffffff");
		ctx.lineWidth = edge * 2;
		ctx.strokeRect(-part.width / 2, -part.height / 2, part.width, part.height);
	}
	ctx.restore();
}

const isOn = ({ clip, seconds }: { clip: PlanClip; seconds: number }) => seconds >= clip.start && seconds < clip.start + clip.seconds;

export function planPainter({ plan, titleClips, canvas }: { plan: Plan; titleClips: readonly TitleClip[]; canvas: CanvasSize }): PaintFrame {
	const clips = [...plan.clips].sort((a, b) => a.lane - b.lane || a.start - b.start);
	const graphics = [...plan.graphics].sort((a, b) => a.lane - b.lane).map(({ type, definitionId, name, start, seconds, params }): TitleClip => ({ type, definitionId, name, start, duration: seconds, params }));
	return ({ ctx, width, height, seconds: clock }) => {
		// Short edits start over before the thumbnail does.
		const seconds = clock % plan.seconds;
		const box = fitViewBox({ content: null, canvas, aspect: width / height });
		const scale = width / box.width;
		ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, canvas.width, canvas.height);
		ctx.clip();
		ctx.fillStyle = "#0b0d13";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		for (const clip of clips) {
			if (!isOn({ clip, seconds })) continue;
			// What was there before stays under a clip that is still arriving.
			const before = clip.transitionIn && clips.findLast((other) => other.lane === clip.lane && Math.abs(other.start + other.seconds - clip.start) < 0.01);
			if (before && clip.transitionIn && seconds - clip.start < clip.transitionIn.seconds) paintClip({ ctx, clip: before, canvas, seconds: clip.start - 0.01 });
			paintClip({ ctx, clip, canvas, seconds });
		}
		paintTitle({ ctx, clips: [...graphics, ...titleClips], canvas, seconds });
		ctx.restore();
	};
}
