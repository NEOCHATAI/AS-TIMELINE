import { getPathExpression, resolveAnimationPathValueAtTime, setPathExpression } from "@/animation";
import { isAnimationStorageKey } from "@/animation/channel-data";
import type { AnimationPath, ElementAnimations } from "@/animation/types";
import type { EditorCore } from "@/core";
import { frameRateToFloat } from "@/fps/utils";
import type { TimelineElement } from "@/timeline";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import type { MediaTime } from "@/wasm";
import { findExpressionProblem } from "./evaluate";

/** One setting of one clip. */
export interface ExpressionTarget {
	editor: EditorCore;
	trackId: string;
	elementId: string;
	propertyPath: AnimationPath;
}

function requireElement({ editor, trackId, elementId }: ExpressionTarget): TimelineElement {
	const [found] = editor.timeline.getElementsWithTracks({ elements: [{ trackId, elementId }] });
	if (!found) throw new Error("This clip is no longer on the timeline.");
	return found.element;
}

/**
 * The clip's animations with another formula on one setting. A new formula's
 * clock starts at the clip's start; the same formula again changes nothing.
 */
function buildAnimations({
	target: { editor, propertyPath },
	element,
	expression,
}: {
	target: ExpressionTarget;
	element: TimelineElement;
	expression: string;
}): ElementAnimations | undefined {
	const text = expression.trim();
	if (text === getPathExpression({ animations: element.animations, propertyPath })) return element.animations;
	const problem = text ? findExpressionProblem({ expression: text }) : null;
	if (problem) throw new Error(problem.message);
	const setting = resolveAnimationTarget({ element, path: propertyPath });
	// Taking a formula off always works, also when its effect is gone.
	if (text && typeof setting?.getBaseValue() !== "number") {
		throw new Error(`"${propertyPath}" isn't a number that can change over time, so it can't have a formula.`);
	}
	const { min, max } = setting?.numericRanges?.value ?? {};
	const fps = editor.project.getActiveOrNull()?.settings.fps;
	return setPathExpression({
		animations: element.animations,
		propertyPath,
		expression: text,
		context: { duration: element.duration, fps: fps && frameRateToFloat(fps), min, max },
	});
}

/**
 * Puts a formula on a setting, as one undo step. An empty text takes it off.
 * Throws an Error in plain words when the formula can't be read.
 */
export function setExpression({ expression, ...target }: ExpressionTarget & { expression: string }): void {
	const { editor, trackId, elementId } = target;
	const element = requireElement(target);
	const animations = buildAnimations({ target, element, expression });
	// The same formula again isn't a step to undo.
	if (animations === element.animations) return;
	editor.timeline.updateElements({ updates: [{ trackId, elementId, patch: { animations } }] });
}

export type ExpressionTrial =
	| { problem: null; animations: ElementAnimations | undefined; result: number }
	| { problem: string };

/** What a formula would do, and the number it gives at one moment. Changes nothing and never throws. */
export function tryExpression({
	expression,
	localTime,
	...target
}: ExpressionTarget & { expression: string; localTime: MediaTime }): ExpressionTrial {
	const { propertyPath } = target;
	try {
		const element = requireElement(target);
		const animations = buildAnimations({ target, element, expression });
		const baseValue = resolveAnimationTarget({ element, path: propertyPath })?.getBaseValue();
		const fallbackValue = Number(baseValue ?? 0);
		return {
			problem: null,
			animations,
			result: resolveAnimationPathValueAtTime({ animations, propertyPath, localTime, fallbackValue }),
		};
	} catch (error) {
		return { problem: error instanceof Error ? error.message : "This formula can't be used." };
	}
}

/** Every formula on a clip, by the path of its setting. */
export function getExpressions({ element }: { element: TimelineElement }): Record<string, string> {
	const { animations } = element;
	return Object.fromEntries(
		Object.keys(animations ?? {}).flatMap((propertyPath) => {
			const expression = isAnimationStorageKey({ key: propertyPath })
				? getPathExpression({ animations, propertyPath })
				: "";
			return expression ? [[propertyPath, expression]] : [];
		}),
	);
}
