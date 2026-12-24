import { graphicsRegistry } from "../registry";
import { ellipseGraphicDefinition } from "./ellipse";
import { arrowGraphicDefinition, lineGraphicDefinition, squiggleGraphicDefinition } from "./lines";
import { polygonGraphicDefinition } from "./polygon";
import { progressBarGraphicDefinition, ringGraphicDefinition } from "./progress";
import { lottieGraphicDefinition } from "./lottie";
import { rectangleGraphicDefinition } from "./rectangle";
import { roundedRectangleGraphicDefinition, slantedBoxGraphicDefinition } from "./rounded-rectangle";
import { starGraphicDefinition } from "./star";
import {
	bellGraphicDefinition,
	burstGraphicDefinition,
	checkGraphicDefinition,
	cornersGraphicDefinition,
	crossGraphicDefinition,
	heartGraphicDefinition,
	speechBubbleGraphicDefinition,
} from "./symbols";

const defaultGraphicDefinitions = [
	rectangleGraphicDefinition,
	roundedRectangleGraphicDefinition,
	ellipseGraphicDefinition,
	lineGraphicDefinition,
	arrowGraphicDefinition,
	polygonGraphicDefinition,
	starGraphicDefinition,
	ringGraphicDefinition,
	speechBubbleGraphicDefinition,
	progressBarGraphicDefinition,
	slantedBoxGraphicDefinition,
	burstGraphicDefinition,
	squiggleGraphicDefinition,
	cornersGraphicDefinition,
	heartGraphicDefinition,
	checkGraphicDefinition,
	crossGraphicDefinition,
	bellGraphicDefinition,
	lottieGraphicDefinition,
];

export function registerDefaultGraphics(): void {
	for (const definition of defaultGraphicDefinitions) {
		if (graphicsRegistry.has(definition.id)) {
			continue;
		}
		graphicsRegistry.register({
			key: definition.id,
			definition,
		});
	}
}

export {
	ellipseGraphicDefinition,
	polygonGraphicDefinition,
	rectangleGraphicDefinition,
	starGraphicDefinition,
};
export { STROKE_ALIGN_PARAM } from "./shared";
