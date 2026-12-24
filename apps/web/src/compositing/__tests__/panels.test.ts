import { expect, test } from "bun:test";

/** Nothing in the panels may touch the page while it is being loaded: the app is built without one. */
test("the panels load without a page", async () => {
	const { CombineTab } = await import("../components/combine-tab");
	const { SelectionTools } = await import("../components/selection-tools");
	const { MotionBlurSection } = await import("../components/motion-blur-section");
	const { MasksTab } = await import("@/masks/components/masks-tab");
	const { TrackTab } = await import("@/follow/components/track-tab");
	const { keepOrphansInPlace } = await import("../orphans");
	const actions = await import("../actions");
	expect([CombineTab, SelectionTools, MotionBlurSection, MasksTab, TrackTab, keepOrphansInPlace, actions.addController].every((part) => typeof part === "function")).toBe(true);
	// Reading that much code takes a while on a slow disk.
}, 120_000);
