// A controller: a layer that is never seen, to move other clips with.

import { graphicsRegistry } from "@/graphics/registry";
import type { GraphicElement, TimelineElement } from "@/timeline";

export const CONTROLLER_ID = "controller";

/** Its own type: a guard for all graphics would tell the compiler that what isn't a controller can't be a shape. */
type Controller = GraphicElement & { definitionId: typeof CONTROLLER_ID };

export const isController = (element: TimelineElement): element is Controller => element.type === "graphic" && element.definitionId === CONTROLLER_ID;

export function registerController(): void {
	if (graphicsRegistry.has(CONTROLLER_ID)) return;
	graphicsRegistry.register({
		key: CONTROLLER_ID,
		definition: {
			id: CONTROLLER_ID,
			name: "Controller",
			keywords: [],
			params: [],
			hidden: true,
			// Only its tile on the timeline is ever drawn: a cross in a circle.
			render({ ctx, width, height }) {
				const [x, y, reach] = [width / 2, height / 2, Math.min(width, height) * 0.45];
				ctx.strokeStyle = "#ffffff";
				ctx.lineWidth = reach * 0.18;
				ctx.beginPath();
				ctx.arc(x, y, reach * 0.55, 0, Math.PI * 2);
				ctx.moveTo(x - reach, y);
				ctx.lineTo(x + reach, y);
				ctx.moveTo(x, y - reach);
				ctx.lineTo(x, y + reach);
				ctx.stroke();
			},
		},
	});
}

registerController();
