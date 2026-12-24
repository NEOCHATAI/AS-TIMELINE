"use client";

import { Section, SectionContent, SectionField, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "@/editor/use-editor";
import type { VisualElement } from "@/timeline";
import { releaseStencil, setMatte } from "../actions";
import { overlaps } from "../clip-link";
import { clipLabel, pictureTracks, placedClips } from "../clips";
import { hasPicture, isByBrightness, isInverted, stencilsFor } from "../matte";
import { type MatteChoice, shownInside } from "../plan-matte";
import { compositingOf, type MatteMode } from "../types";
import { act, Hint, ToggleRow } from "./shared";

const OFF = "off";
const ABOVE = "above";

const modeOf = ({ byBrightness, inverted }: { byBrightness: boolean; inverted: boolean }): MatteMode =>
	byBrightness ? (inverted ? "luma-inverted" : "luma") : inverted ? "alpha-inverted" : "alpha";

/** Shows a clip only inside a title, a shape or another picture. */
export function MatteSection({ element }: { element: VisualElement }) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const { matte } = compositingOf(element);
	const mode = matte?.mode ?? "alpha";
	const stencils = stencilsFor({ element, tracks: pictureTracks(tracks) });
	const inside = shownInside({ tracks, clipId: element.id });
	const others = placedClips(tracks)
		.map((clip) => clip.element)
		.filter((other) => hasPicture(other) && other.id !== element.id && overlaps(other, element));
	// The linked clip may be a half with another id, or gone.
	const chosen = matte?.from && (stencils[0]?.element.id ?? matte.from.id);
	const isGone = chosen !== undefined && !others.some(({ id }) => id === chosen);
	const choose = (change: Partial<MatteChoice>) =>
		act(() => setMatte({ editor, clipId: element.id, choice: { mode, stencilId: chosen, ...change } }));

	return (
		<Section collapsible sectionKey={`${element.id}:matte`}>
			<SectionHeader>
				<SectionTitle>Show inside another clip</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<SectionField label="Inside">
						<Select
							value={matte ? (chosen ?? ABOVE) : OFF}
							onValueChange={(value) =>
								value === OFF
									? act(() => setMatte({ editor, clipId: element.id, choice: null }))
									: choose({ stencilId: value === ABOVE ? undefined : value })
							}
						>
							<SelectTrigger className="w-full" aria-label="Show inside">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={OFF}>Nothing, show all of it</SelectItem>
								<SelectItem value={ABOVE}>The clip right above</SelectItem>
								{isGone && (
									<SelectItem value={chosen} disabled>
										A clip that isn't over this one
									</SelectItem>
								)}
								{others.map((other) => (
									<SelectItem key={other.id} value={other.id}>
										<span className="block max-w-48 truncate">{clipLabel(other)}</span>
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					{matte && (
						<>
							<SectionField label="Show it where the other clip is">
								<Segmented
									label="Show it where the other clip is"
									value={isByBrightness(mode) ? "bright" : "solid"}
									onChange={(value) => choose({ mode: modeOf({ byBrightness: value === "bright", inverted: isInverted(mode) }) })}
									items={[
										{ value: "solid", label: "Solid", title: "Follows the shape: letters, a cut-out, a drawing" },
										{ value: "bright", label: "Bright", title: "White shows it, black hides it, grey shows it partly" },
									]}
								/>
							</SectionField>
							<ToggleRow
								label="Show the outside instead"
								isOn={isInverted(mode)}
								onChange={(inverted) => choose({ mode: modeOf({ byBrightness: isByBrightness(mode), inverted }) })}
							/>
							<Hint>
								{stencils.length > 0
									? `"${clipLabel(stencils[0].element)}" gives the shape, so it isn't seen itself. You can still move, animate and style it.`
									: "Nothing overlaps this clip there, so all of it is shown."}
							</Hint>
						</>
					)}
					{inside.length > 0 && (
						<>
							<Hint>
								{`This clip gives its shape to "${clipLabel(inside[0].element)}"${inside.length > 1 ? ` and ${inside.length - 1} more` : ""}, so it isn't seen itself.`}
							</Hint>
							<Button variant="secondary" size="sm" onClick={() => act(() => releaseStencil({ editor, clipId: element.id }))}>
								Show it as a normal clip
							</Button>
						</>
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
