import type { EffectPass } from "@/effects/types";
import type { RetimeConfig } from "@/timeline";
import type { ClipStabilizer } from "@/timeline/types";
import { type AnyBaseNode, BaseNode } from "./base-node";

export type BlurBackgroundNodeParams = {
	mediaId: string;
	/** The clip's id. */
	owner: string;
	isPreview?: boolean;
	url: string;
	file: File;
	mediaType: "video" | "image";
	duration: number;
	timeOffset: number;
	trimStart: number;
	trimEnd: number;
	retime?: RetimeConfig;
	stabilizer?: ClipStabilizer;
	/** Draws this instead of the file. */
	nested?: AnyBaseNode;
	blurIntensity: number;
};

export type BackdropSource = {
	source: CanvasImageSource;
	/** See ResolvedVisualSourceNodeState.sourceVersion. */
	version?: number;
	width: number;
	height: number;
};

export interface ResolvedBlurBackgroundNodeState {
	backdropSource: BackdropSource;
	passes: EffectPass[];
}

export class BlurBackgroundNode extends BaseNode<
	BlurBackgroundNodeParams,
	ResolvedBlurBackgroundNodeState
> {}
