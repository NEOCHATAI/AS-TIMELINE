"use client";

import type { VisualElement } from "@/timeline";
import { isController } from "../controller";
import { MatteSection } from "./matte-section";
import { ParentSection } from "./parent-section";

/** How a clip works together with other clips. */
export function CombineTab({ element }: { element: VisualElement; trackId: string }) {
	return (
		<div className="flex flex-col">
			{!isController(element) && <MatteSection element={element} />}
			<ParentSection element={element} />
		</div>
	);
}
