"use client";

import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import type { EffectElement } from "@/timeline";
import { applyCameraMove, CAMERA_MOVES, type CameraMove } from "../moves";

/** Ready-made moves over the whole length of a camera layer. */
export function CameraMoves({ element, trackId }: { element: EffectElement; trackId: string }) {
	const editor = useEditor();
	const choose = (move: CameraMove) => {
		const canvas = editor.project.getActive()?.settings.canvasSize;
		if (!canvas) return;
		const patch = applyCameraMove({ move, params: element.params, animations: element.animations, duration: element.duration, canvas });
		editor.timeline.updateElements({ updates: [{ trackId, elementId: element.id, patch }] });
	};

	return (
		<Section collapsible sectionKey={`${element.id}:camera-moves`}>
			<SectionHeader>
				<SectionTitle>Camera moves</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<div className="grid grid-cols-2 gap-1.5">
					{CAMERA_MOVES.map((move) => (
						<Button key={move.id} variant="secondary" size="sm" onClick={() => choose(move)} data-testid={`camera-${move.id}`}>
							{move.name}
						</Button>
					))}
				</div>
			</SectionContent>
		</Section>
	);
}
