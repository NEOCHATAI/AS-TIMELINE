"use client";

import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import type { VisualElement } from "@/timeline";
import { buildEffectElement } from "@/timeline/element-utils";
import { cameraAt } from "../camera-layer";
import { CAMERA_TYPE } from "../camera-effect";
import { IS_3D_KEY } from "../clip-params";

/** Under a 3D clip's settings: a camera to film it with, while there is none. */
export function CameraPrompt({ element }: { element: VisualElement }) {
	const editor = useEditor();
	const isFilmed = useEditor((e) => {
		const tracks = e.scenes.getActiveSceneOrNull()?.tracks;
		return Boolean(tracks && cameraAt({ tracks, time: e.playback.getCurrentTime() }));
	});
	if (element.params[IS_3D_KEY] !== true || isFilmed) return null;

	const addCamera = () =>
		editor.timeline.insertElement({
			placement: { mode: "auto", trackType: "effect" },
			element: buildEffectElement({ effectType: CAMERA_TYPE, startTime: element.startTime, duration: element.duration }),
		});

	return (
		<div className="flex flex-col gap-2 px-3.5 pb-4">
			<p className="text-muted-foreground text-xs text-pretty">A camera layer moves through all 3D clips at once, with ready-made moves and background blur.</p>
			<Button variant="secondary" size="sm" onClick={addCamera} data-testid="add-camera">
				Add a camera
			</Button>
		</div>
	);
}
