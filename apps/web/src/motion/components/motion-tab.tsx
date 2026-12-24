"use client";

import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Section, SectionContent, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import type { ParamDefinition } from "@/params";
import { textAnimationParams } from "@/text/animation/params";
import type { TextElement, TimelineElement, VisualElement } from "@/timeline";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import { motionParams } from "../params";
import { getLoopMotion } from "../presets";

interface Group {
	title: string;
	/** The preset choice; the rest shows once one is picked. */
	main: string;
	keys: (key: string) => boolean;
}

const MOTION_GROUPS: readonly Group[] = [
	{ title: "Entrance", main: "motion.in", keys: (key) => key.startsWith("motion.in") },
	{ title: "Exit", main: "motion.out", keys: (key) => key.startsWith("motion.out") },
	{ title: "While on screen", main: "motion.loop", keys: (key) => key.startsWith("motion.loop") },
];

const TEXT_GROUPS: readonly Group[] = [
	{ title: "Letters in", main: "animateIn", keys: (key) => key.startsWith("animateIn") },
	{ title: "Letters out", main: "animateOut", keys: (key) => key.startsWith("animateOut") },
	{ title: "Letters loop", main: "animateLoop", keys: (key) => key.startsWith("animateLoop") },
	{ title: "Word highlight", main: "karaoke", keys: (key) => key.startsWith("karaoke") && key !== "karaoke.timing" },
];

function ParamGroup({ element, trackId, group, params }: { element: VisualElement; trackId: string; group: Group; params: readonly ParamDefinition[] }) {
	const { renderElement, previewUpdates, commit } = useElementPreview<VisualElement>({ trackId, elementId: element.id, fallback: element });
	const isOn = (renderElement.params[group.main] ?? "none") !== "none";
	const isShown = ({ key }: ParamDefinition) => {
		if (!group.keys(key)) return false;
		if (key === "motion.loop.intensity" && getLoopMotion(renderElement.params["motion.loop"])?.hasNoStrength) return false;
		return isOn || key === group.main;
	};
	return (
		<Section collapsible sectionKey={`${element.id}:${group.main}`}>
			<SectionHeader>
				<SectionTitle>{group.title}</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields className="gap-1.5">
					{params
						.filter(isShown)
						.map((param) => (
							<PropertyParamField
								key={param.key}
								param={param}
								value={renderElement.params[param.key] ?? param.default}
								onPreview={(value) => previewUpdates({ params: { ...renderElement.params, [param.key]: value } } as Partial<TimelineElement>)}
								onCommit={commit}
							/>
						))}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}

/** Entrance, exit and movement of any visual clip. */
export function MotionTab({ element, trackId }: { element: VisualElement; trackId: string }) {
	return (
		<div className="flex flex-col">
			{MOTION_GROUPS.map((group) => (
				<ParamGroup key={group.main} element={element} trackId={trackId} group={group} params={motionParams} />
			))}
		</div>
	);
}

/** Letter, word and line animation of a text, then the motion of the whole clip. */
export function TextAnimationTab({ element, trackId }: { element: TextElement; trackId: string }) {
	return (
		<div className="flex flex-col">
			{TEXT_GROUPS.map((group) => (
				<ParamGroup key={group.main} element={element} trackId={trackId} group={group} params={textAnimationParams} />
			))}
			<MotionTab element={element} trackId={trackId} />
		</div>
	);
}
