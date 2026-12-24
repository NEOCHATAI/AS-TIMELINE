import type { EffectDefinition } from "@/effects/types";

/** "isf-bad-tv" reads better than nothing when the pack it came from is gone. */
function nameFromType(type: string): string {
	const words = type.replace(/^(?:isf|dctl|lut|gl)-/, "").replace(/-[a-z0-9]{10}$/, "").replaceAll("-", " ");
	return `${words.charAt(0).toUpperCase()}${words.slice(1)} (not installed)`;
}

export class EffectsRegistry {
	private definitions = new Map<string, EffectDefinition>();
	private missing = new Map<string, EffectDefinition>();

	register({ key, definition }: { key: string; definition: EffectDefinition }): void {
		this.definitions.set(key, definition);
	}

	unregister(key: string): void {
		this.definitions.delete(key);
	}

	has(key: string): boolean {
		return this.definitions.has(key);
	}

	/**
	 * A project may use an effect from a pack that was removed. It gets a stand-in
	 * that does nothing, so the project still opens and the effect stays listed.
	 */
	get(key: string): EffectDefinition {
		const found = this.definitions.get(key) ?? this.missing.get(key);
		if (found) return found;
		const standIn: EffectDefinition = {
			type: key,
			name: nameFromType(key),
			keywords: [],
			params: [],
			renderer: { passes: [] },
			missing: true,
		};
		this.missing.set(key, standIn);
		return standIn;
	}

	getAll(): EffectDefinition[] {
		return [...this.definitions.values()];
	}
}

export const effectsRegistry = new EffectsRegistry();
