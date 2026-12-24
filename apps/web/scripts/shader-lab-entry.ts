// Bundled by shell/test/shader-lab.mjs and run in a bare window, so the effect
// shaders can be compiled and measured in seconds without building the app.
import { effectsRegistry } from "@/effects/registry";
import { registerDefaultEffects } from "@/effects/definitions";
import { buildDefaultParamValues } from "@/params/registry";
import { fxRenderer } from "@/services/renderer/fx/fx-renderer";
import { encodeLut, identityLut, parseCube } from "@/effects/color/cube-lut";
import { effectFromItem } from "@/packs/definitions";
import { importPackFiles } from "@/packs/import";
import { findMissingItems, listEffects, listTransitions, uninstallItem } from "@/packs/catalog";
import { buildDefaults } from "@/packs/settings";
import { STILL_COLUMNS, STILL_SIZE } from "@/packs/stills";
import { drawSampleScene } from "@/transitions/sample-scene";
import { getTransition } from "@/transitions/definitions";

registerDefaultEffects();

Object.assign(window, {
	lab: { effectsRegistry, buildDefaultParamValues, fxRenderer, encodeLut, identityLut, parseCube },
	packLab: {
		effectFromItem,
		importPackFiles,
		findMissingItems,
		listEffects,
		listTransitions,
		uninstallItem,
		transitionItem: (type: string) => getTransition(type)?.pack,
		buildDefaults,
		drawSampleScene,
		STILL_COLUMNS,
		STILL_SIZE,
	},
});
