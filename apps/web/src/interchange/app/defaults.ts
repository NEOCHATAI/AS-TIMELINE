import { buildDefaultParamValues, getBuiltInElementParams } from "@/params/registry";
import type { ElementDefaults } from "../from-scene";

/** The settings a new clip of each kind starts with. */
export const elementDefaults = (): ElementDefaults => ({
	video: buildDefaultParamValues(getBuiltInElementParams({ type: "video" })),
	image: buildDefaultParamValues(getBuiltInElementParams({ type: "image" })),
	audio: buildDefaultParamValues(getBuiltInElementParams({ type: "audio" })),
	text: buildDefaultParamValues(getBuiltInElementParams({ type: "text" })),
});
