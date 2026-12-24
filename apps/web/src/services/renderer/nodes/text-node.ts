import { BaseNode } from "./base-node";
import type { TextElement } from "@/timeline";
import type { EffectPass, GpuEffectInstance } from "@/effects/types";
import type { NodeTransitions } from "@/transitions/types";
import type { ActiveTransition } from "@/transitions/resolve";
import type { BlendMode, Transform } from "@/rendering";
import { drawText } from "@/text/draw";
import type { MeasuredTextElement } from "@/text/measure-element";
import type { TextScene } from "@/text/scene";
import type { MotionState } from "@/motion/types";
import type { OpenShutter, Shutter } from "@/compositing/motion-blur";
import type { CarriedBy } from "@/compositing/rig";
import type { ClipSpace } from "@/space/camera";

export type TextNodeParams = TextElement & {
	transform: Transform;
	opacity: number;
	blendMode?: BlendMode;
	canvasCenter: { x: number; y: number };
	canvasHeight: number;
	textBaseline?: CanvasTextBaseline;
	transitions?: NodeTransitions;
	/** Set for text that moves with another clip. */
	carriedBy?: CarriedBy;
	/** Set for text with motion blur. */
	shutter?: OpenShutter;
};

export interface ResolvedTextNodeState {
	transform: Transform;
	/** Set for text that stands in space. */
	space?: ClipSpace | null;
	shutter?: Shutter;
	opacity: number;
	textColor: string;
	backgroundColor: string;
	effectPasses: EffectPass[][];
	gpuEffects: GpuEffectInstance[];
	transition?: ActiveTransition;
	measuredText: MeasuredTextElement;
	/** Styling, and where each piece is while the text is animated. */
	scene: TextScene;
	/** Moves the finished picture, so it costs no redraw. */
	motion: MotionState | null;
	/** How much the clip this one moves with has turned and grown the space the motion happens in. */
	motionSpace?: { turn: number; growth: number };
}

export class TextNode extends BaseNode<TextNodeParams, ResolvedTextNodeState> {}

export function renderTextToContext({
	node,
	ctx,
}: {
	node: TextNode;
	ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
}): void {
	const resolved = node.resolved;
	if (!resolved) {
		return;
	}

	const x = resolved.transform.position.x + node.params.canvasCenter.x;
	const y = resolved.transform.position.y + node.params.canvasCenter.y;

	ctx.save();
	ctx.translate(x, y);
	ctx.scale(resolved.transform.scaleX, resolved.transform.scaleY);
	if (resolved.transform.rotate) {
		ctx.rotate((resolved.transform.rotate * Math.PI) / 180);
	}

	drawText({
		ctx,
		layout: resolved.measuredText,
		textColor: resolved.textColor,
		background: resolved.measuredText.resolvedBackground,
		backgroundColor: resolved.backgroundColor,
		...resolved.scene,
	});

	ctx.restore();
}
