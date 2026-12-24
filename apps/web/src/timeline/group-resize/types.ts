import type { FrameRate } from "opencut-wasm";
import type { ElementRef, RetimeConfig } from "@/timeline/types";
import type { MediaTime } from "@/wasm";

export type ResizeSide = "left" | "right";

export interface GroupResizeMember extends ElementRef {
	startTime: MediaTime;
	duration: MediaTime;
	trimStart: MediaTime;
	trimEnd: MediaTime;
	sourceDuration?: MediaTime;
	retime?: RetimeConfig;
	leftNeighborBound: MediaTime | null;
	rightNeighborBound: MediaTime | null;
}

export interface GroupResizeUpdate extends ElementRef {
	patch: {
		trimStart: MediaTime;
		trimEnd: MediaTime;
		startTime: MediaTime;
		duration: MediaTime;
		/** Only for clips with a speed curve, which moves with the clip's start. */
		retime?: RetimeConfig;
	};
}

export interface GroupResizeResult {
	deltaTime: MediaTime;
	updates: GroupResizeUpdate[];
}

export interface ComputeGroupResizeArgs {
	members: GroupResizeMember[];
	side: ResizeSide;
	deltaTime: MediaTime;
	fps: FrameRate;
}

/** One edge of one clip. */
export interface ResizeEdge {
	member: GroupResizeMember;
	side: ResizeSide;
}

export interface ComputeEdgeResizeArgs {
	edges: ResizeEdge[];
	deltaTime: MediaTime;
	fps: FrameRate;
	/** How far the edges may move for reasons of the caller's own. */
	limits?: { min: MediaTime | null; max: MediaTime | null };
}
