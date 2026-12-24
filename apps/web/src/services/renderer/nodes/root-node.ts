import type { MatteMode } from "@/compositing/types";
import { type AnyBaseNode, BaseNode } from "./base-node";

export type RootNodeParams = {
	duration: number;
};

/** What cuts a clip out: other clips of the same timeline, one after the other. */
export interface NodeMatte {
	mode: MatteMode;
	stencils: readonly AnyBaseNode[];
}

export class RootNode extends BaseNode<RootNodeParams> {
	mattes: ReadonlyMap<AnyBaseNode, NodeMatte> = new Map();
	/** Children that are only seen through the clips they cut out. */
	stencils: ReadonlySet<AnyBaseNode> = new Set();

	get duration() {
		return this.params.duration ?? 0;
	}
}
