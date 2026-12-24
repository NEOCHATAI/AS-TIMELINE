"use client";

import { Section, SectionContent, SectionField, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "@/editor/use-editor";
import type { VisualElement } from "@/timeline";
import { addController, releaseChildren, setParent } from "../actions";
import { linkedClips, overlaps } from "../clip-link";
import { clipLabel, placedClips } from "../clips";
import { isController } from "../controller";
import { hasPlace } from "../matte";
import { movedBy } from "../plan-parent";
import { compositingOf } from "../types";
import { act, Hint } from "./shared";

const NOTHING = "nothing";

/** Makes a clip move, grow and turn with another one. */
export function ParentSection({ element }: { element: VisualElement }) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const { parent } = compositingOf(element);
	const clips = placedClips(tracks);
	const pieces = parent ? linkedClips({ link: parent.to, clips }) : [];
	const chosen = pieces.find((piece) => overlaps(piece.element, element)) ?? pieces[0];
	const others = clips.map((clip) => clip.element).filter((other) => hasPlace(other) && other.id !== element.id && (overlaps(other, element) || other.id === chosen?.element.id));
	const children = movedBy({ tracks, clipId: element.id });
	const isInvisible = isController(element);

	return (
		<Section collapsible sectionKey={`${element.id}:parent`}>
			<SectionHeader>
				<SectionTitle>Move with another clip</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					{isInvisible && <Hint>A controller is never seen. Move, turn, resize or animate it, and the clips tied to it do the same.</Hint>}
					<SectionField label="Moves with">
						<Select
							value={chosen?.element.id ?? NOTHING}
							onValueChange={(value) => act(() => setParent({ editor, clipIds: [element.id], parentId: value === NOTHING ? null : value }))}
						>
							<SelectTrigger className="w-full" aria-label="Moves with">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NOTHING}>Nothing, moves by itself</SelectItem>
								{others.map((other) => (
									<SelectItem key={other.id} value={other.id}>
										<span className="block max-w-48 truncate">{clipLabel(other)}</span>
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					{chosen && <Hint>{`Moves, grows and turns with "${clipLabel(chosen.element)}". You can still move and animate it by itself.`}</Hint>}
					{!chosen && !isInvisible && children.length === 0 && (
						<>
							<Hint>Or steer it with a controller: an invisible layer that moves every clip tied to it.</Hint>
							<Button variant="secondary" size="sm" onClick={() => act(() => addController({ editor, clipIds: [element.id] }))}>
								Add a controller
							</Button>
						</>
					)}
					{children.length > 0 && (
						<>
							<Hint>
								{`"${clipLabel(children[0].element)}"${children.length > 1 ? ` and ${children.length - 1} more move` : " moves"} with this ${isInvisible ? "controller" : "clip"}.`}
							</Hint>
							<Button variant="secondary" size="sm" onClick={() => act(() => releaseChildren({ editor, clipId: element.id }))}>
								{children.length > 1 ? "Let them go" : "Let it go"}
							</Button>
						</>
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
