import { effectsRegistry } from "@/effects/registry";
import { registerDefaultGraphics } from "@/graphics/definitions";
import { LOTTIE_GRAPHIC_ID } from "@/graphics/definitions/lottie";
import { graphicsRegistry } from "@/graphics/registry";
import { motionParams } from "@/motion/params";
import type { ParamDefinition } from "@/params";
import { getBuiltInElementParams } from "@/params/registry";
import { getTransition } from "@/transitions/definitions";
import type { Vocabulary } from "./format";

/** Where and how big a clip is belongs to its slot, and is worked out for each new clip. */
const PLACEMENT = /^transform\./;

/** The app's own titles go below what the sliders offer: lines under one percent, boxes tighter than the text. */
const LOWEST: Readonly<Record<string, number>> = { "transform.scaleX": 0, "transform.scaleY": 0, "background.paddingX": -200, "background.paddingY": -200 };

const withLowest = (definition: ParamDefinition): ParamDefinition => (definition.type === "number" && definition.key in LOWEST ? { ...definition, min: LOWEST[definition.key] } : definition);

/** Once each: some settings are listed for several kinds of clip. */
const unique = (definitions: readonly ParamDefinition[]) => [...new Map(definitions.map((definition) => [definition.key, withLowest(definition)])).values()];

export function appVocabulary(): Vocabulary {
	// Otherwise they are only known after the first shape was drawn.
	registerDefaultGraphics();
	return {
		clip: unique([...getBuiltInElementParams({ type: "video" }), ...motionParams]).filter(({ key }) => !PLACEMENT.test(key)),
		text: unique([...getBuiltInElementParams({ type: "text" }), ...motionParams]),
		// An animation file travels inside its clip. That is more than a template may carry.
		shape: (id) => (id !== LOTTIE_GRAPHIC_ID && graphicsRegistry.has(id) ? unique([...getBuiltInElementParams({ type: "graphic" }), ...motionParams, ...graphicsRegistry.get(id).params]) : null),
		effect: (type) => (effectsRegistry.has(type) ? effectsRegistry.get(type).params : null),
		transition: (type) => {
			const definition = getTransition(type);
			return definition ? (definition.params ?? []) : null;
		},
	};
}
