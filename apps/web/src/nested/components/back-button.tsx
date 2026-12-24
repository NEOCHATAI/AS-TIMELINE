"use client";

import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { invokeAction } from "@/actions";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { timelineAround } from "../actions";
import { useTrailStore } from "../trail-store";

/** Leads out of a compound clip's timeline, to the one it is a clip of. */
export function BackButton() {
	const scenes = useEditor((e) => e.scenes.getScenes());
	const sceneId = useEditor((e) => e.scenes.getActiveSceneOrNull()?.id);
	const steps = useTrailStore((state) => state.steps);
	const shortcut = useShortcutLabel("leave-compound");
	const around = sceneId ? timelineAround({ scenes, sceneId, steps }) : null;
	if (!around) return null;
	return (
		<Button variant="secondary" size="sm" className="h-7 gap-1 rounded-lg pr-3 pl-1.5" title={`Back to ${around.name}${shortcut ? ` (${shortcut})` : ""}`} onClick={() => invokeAction("leave-compound")}>
			<HugeiconsIcon icon={ArrowLeft01Icon} className="size-4" />
			<span className="max-w-32 truncate">{around.name}</span>
		</Button>
	);
}
