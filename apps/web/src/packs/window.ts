// `window.__asTimelinePacks`: the pack functions for the end-to-end tests and the
// developer tools, which can't reach modules.

import { findMissingItems, listEffects, listTransitions, packsReady, uninstallItem } from "./catalog";

declare global {
	interface Window {
		__asTimelinePacks?: Readonly<Record<string, unknown>>;
	}
}

export function exposePacks(): void {
	if (typeof window === "undefined") return;
	window.__asTimelinePacks = {
		packsReady,
		listEffects,
		listTransitions,
		uninstallItem,
		importPackFiles: async (files: File[]) => (await import("./import")).importPackFiles(files),
		/** For the open project. */
		findMissingItems: async () => {
			const { EditorCore } = await import("@/core");
			return findMissingItems(EditorCore.getInstance().scenes.getActiveScene().tracks);
		},
	};
}
