"use client";

import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import type { ElementRef } from "@/timeline";
import { addController, putVideoInsideText } from "../actions";
import { findClip } from "../clips";
import { isController } from "../controller";
import { hasPlace } from "../matte";
import { sortForStencil } from "../plan-matte";
import { act } from "./shared";

/** What can be done with several clips at once, while they are selected. */
export function SelectionTools({ clips }: { clips: readonly ElementRef[] }) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const chosen = clips.flatMap(({ elementId }) => findClip({ tracks, id: elementId })?.element ?? []).filter(hasPlace);
	const canGroup = chosen.length > 1 && !chosen.some(isController);
	const sorted = sortForStencil({ tracks, clips });
	const isText = sorted?.stencil.element.type === "text";
	const what = !sorted || sorted.pictures.length > 1 ? "these clips" : sorted.pictures[0].element.type === "image" ? "this picture" : "this video";
	return (
		<>
			{sorted && (
				<Button
					size="sm"
					onClick={() => act(() => putVideoInsideText({ editor, clips }), isText ? "The letters now show the picture" : "The shape now shows the picture")}
				>
					{`Put ${what} inside the ${isText ? "text" : "shape"}`}
				</Button>
			)}
			{canGroup && (
				<Button
					size="sm"
					variant="secondary"
					title="Adds an invisible layer. Move, turn or animate it, and these clips do the same."
					onClick={() => act(() => addController({ editor, clipIds: chosen.map(({ id }) => id) }), "Move the controller to move them all")}
				>
					Move them together
				</Button>
			)}
		</>
	);
}
