import {
	VisualNode,
	type ResolvedVisualSourceNodeState,
	type VisualNodeParams,
} from "./visual-node";

import type { ClipCutout, MatteFile } from "@/cutout/types";
import type { ClipStabilizer } from "@/timeline/types";
import type { AnyBaseNode } from "./base-node";

export interface VideoNodeParams extends VisualNodeParams {
	url: string;
	file: File;
	mediaId: string;
	/** The clip's id. */
	owner: string;
	isPreview?: boolean;
	stabilizer?: ClipStabilizer;
	cutout?: ClipCutout;
	mattes?: readonly MatteFile[];
	/** Draws this instead of the file. */
	nested?: AnyBaseNode;
}

export class VideoNode extends VisualNode<
	VideoNodeParams,
	ResolvedVisualSourceNodeState
> {}
