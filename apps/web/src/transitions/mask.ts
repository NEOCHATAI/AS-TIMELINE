import type { MaskShape } from "./types";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Soft edge width, as a fraction of the distance a wipe travels. */
const FEATHER = 0.06;
const BLIND_COUNT = 8;

/** Paints white where the arriving clip should be visible. */
export function drawTransitionMask({
	ctx,
	shape,
	width,
	height,
}: {
	ctx: Context;
	shape: MaskShape;
	width: number;
	height: number;
}): void {
	const amount = Math.min(1, Math.max(0, shape.amount));
	ctx.fillStyle = "#ffffff";

	if (shape.kind === "wipe") {
		const edge = amount * (1 + FEATHER) - FEATHER;
		// The gradient runs from where the wipe starts to where it ends.
		const [x0, y0, x1, y1] = {
			left: [width, 0, 0, 0],
			right: [0, 0, width, 0],
			up: [0, height, 0, 0],
			down: [0, 0, 0, height],
		}[shape.direction];
		const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
		const clamp = (stop: number) => Math.min(1, Math.max(0, stop));
		gradient.addColorStop(clamp(edge), "#ffffff");
		gradient.addColorStop(clamp(edge + FEATHER), "rgba(255,255,255,0)");
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, width, height);
		return;
	}

	if (shape.kind === "circle") {
		const radius = (Math.hypot(width, height) / 2) * amount;
		ctx.beginPath();
		if (shape.inverted) ctx.rect(0, 0, width, height);
		ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
		ctx.fill("evenodd");
		return;
	}

	if (shape.kind === "clock") {
		ctx.beginPath();
		ctx.moveTo(width / 2, height / 2);
		ctx.arc(
			width / 2,
			height / 2,
			Math.hypot(width, height),
			-Math.PI / 2,
			-Math.PI / 2 + Math.PI * 2 * amount,
		);
		ctx.closePath();
		ctx.fill();
		return;
	}

	const slat = width / BLIND_COUNT;
	for (let index = 0; index < BLIND_COUNT; index++) {
		ctx.fillRect(Math.floor(index * slat), 0, Math.ceil(slat * amount), height);
	}
}
