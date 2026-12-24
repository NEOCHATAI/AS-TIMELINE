import type { MatteFile } from "@/cutout/types";
import type { MediaAssetData } from "@/services/storage/types";
import type { SceneTracks } from "@/timeline/types";

export type MediaType = "image" | "video" | "audio";

export interface MediaAsset
	extends Omit<MediaAssetData, "size" | "lastModified" | "mattes" | "hasProxy" | "isRemoved"> {
	file: File;
	/** What to keep of it where its background was removed. */
	mattes?: MatteFile[];
	/** A light copy for the preview. */
	proxy?: File;
	url?: string;
	/** The timeline this stands for. It has no file then: `file` is empty and there is no `url`. */
	nested?: NestedTimeline;
}

export interface NestedTimeline {
	sceneId: string;
	tracks: SceneTracks;
	/** Its picture tracks are cameras filming the same thing; a clip shows one of them. */
	isMulticam: boolean;
}
