import type { MaskableElement, VisualElement } from "./types";
import type { ParamValues } from "@/params";
import type { MediaTime } from "@/wasm";

interface BaseDragData {
	id: string;
	name: string;
}

/** Where media was let go: a track that exists, or a new one at `trackIndex`. */
export interface MediaDropPlace {
	startTime: MediaTime;
	trackId: string | null;
	trackIndex: number;
}

export interface MediaDragData extends BaseDragData {
	type: "media";
	mediaType: "image" | "video" | "audio";
	targetElementTypes?: MaskableElement["type"][];
	/** For media that isn't in the project yet. It is fetched after the drop. */
	onDrop?: (place: MediaDropPlace) => void;
}

export interface TextDragData extends BaseDragData {
	type: "text";
	content: string;
}

export interface StickerDragData extends BaseDragData {
	type: "sticker";
	stickerId: string;
}

export interface GraphicDragData extends BaseDragData {
	type: "graphic";
	definitionId: string;
	params: Partial<ParamValues>;
}

export interface EffectDragData extends BaseDragData {
	type: "effect";
	effectType: string;
	targetElementTypes: VisualElement["type"][];
}

export type TimelineDragData =
	| MediaDragData
	| TextDragData
	| StickerDragData
	| GraphicDragData
	| EffectDragData;
