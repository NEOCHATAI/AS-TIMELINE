// Compiles the shaders a project uses in the background, so the playhead
// doesn't stumble the first time it reaches one.

import { effectsRegistry } from "@/effects/registry";
import { packsReady } from "@/packs/catalog";
import type { SceneTracks } from "@/timeline";
import { getTransition } from "@/transitions/definitions";
import { fxRenderer } from "./fx-renderer";

export function prepareShaders(tracks: SceneTracks): void {
	const effects = new Set<string>();
	const transitions = new Set<string>();
	for (const track of [...tracks.overlay, tracks.main]) {
		for (const element of track.elements) {
			if (element.type === "effect") effects.add(element.effectType);
			if ("effects" in element) for (const effect of element.effects ?? []) if (effect.enabled) effects.add(effect.type);
			if ("transitionIn" in element && element.transitionIn) transitions.add(element.transitionIn.type);
			if ("transitionOut" in element && element.transitionOut) transitions.add(element.transitionOut.type);
		}
	}
	if (effects.size + transitions.size === 0) return;
	void packsReady().then(() => {
		const items = [
			...[...effects].map((type) => (effectsRegistry.has(type) ? effectsRegistry.get(type).pack : undefined)),
			...[...transitions].map((type) => getTransition(type)?.pack),
		];
		for (const item of items) if (item) fxRenderer.prepare(item);
	});
}
