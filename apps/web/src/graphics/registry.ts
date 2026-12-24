import { DefinitionRegistry } from "@/params/registry";
import { drawAtDisplaySize } from "./display-size";
import type { GraphicDefinition } from "./types";

export class GraphicsRegistry extends DefinitionRegistry<string, GraphicDefinition> {
	constructor() {
		super("graphic");
	}

	register({ key, definition }: { key: string; definition: GraphicDefinition }): void {
		super.register({ key, definition: drawAtDisplaySize({ definition }) });
	}

	/** The shapes to offer people; hidden ones can still be looked up by id. */
	getAll(): GraphicDefinition[] {
		return super.getAll().filter((definition) => !definition.hidden);
	}
}

export const graphicsRegistry = new GraphicsRegistry();
