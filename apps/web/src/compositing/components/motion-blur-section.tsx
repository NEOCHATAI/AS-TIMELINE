"use client";

import { useState } from "react";
import { Section, SectionContent, SectionField, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Slider } from "@/components/ui/slider";
import { useEditor } from "@/editor/use-editor";
import type { VisualElement } from "@/timeline";
import { setMotionBlur, setShutterAngle } from "../actions";
import { SHUTTER, shutterAngleOf } from "../motion-blur";
import { compositingOf } from "../types";
import { act, Hint, ToggleRow } from "./shared";

/** Blurs a clip along its way while it moves, and says how much the whole project blurs. */
export function MotionBlurSection({ element }: { element: VisualElement }) {
	const editor = useEditor();
	const saved = useEditor((e) => shutterAngleOf(e.scenes.getActiveScene().tracks));
	const [dragged, setDragged] = useState<number | null>(null);
	const angle = dragged ?? saved;
	const isOn = compositingOf(element).motionBlur === true;

	return (
		<Section collapsible sectionKey={`${element.id}:motion-blur`}>
			<SectionHeader>
				<SectionTitle>Motion blur</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<ToggleRow label="Blur it while it moves" isOn={isOn} onChange={(next) => act(() => setMotionBlur({ editor, clipIds: [element.id], isOn: next }))} />
					{isOn ? (
						<>
							<SectionField label={`Shutter: ${angle}°`}>
								<Slider
									aria-label="Shutter, in degrees"
									min={SHUTTER.min}
									max={SHUTTER.max}
									step={15}
									value={[angle]}
									onValueChange={([next]) => setDragged(next)}
									onValueCommit={([next]) => {
										setDragged(null);
										act(() => setShutterAngle({ editor, angle: next }));
									}}
								/>
							</SectionField>
							<Hint>180° looks like film, more smears more. Counts for every clip with motion blur in this project.</Hint>
						</>
					) : (
						<Hint>Makes fast moves, turns and zooms of this clip look smooth, as if a camera had filmed them.</Hint>
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
