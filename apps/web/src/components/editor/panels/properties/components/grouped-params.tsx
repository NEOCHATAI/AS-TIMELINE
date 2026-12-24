"use client";

import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import type { TimelineElement } from "@/timeline";
import { ElementParamsTab } from "./element-params-tab";

export interface ParamGroup {
	id: string;
	label: string;
	keys: readonly string[];
	isOpen?: boolean;
}

/** The settings most people need first, then the rest in groups that open on a click. */
export function GroupedParams({
	element,
	trackId,
	main,
	groups,
	sectionKey,
}: {
	element: TimelineElement;
	trackId: string;
	main: readonly string[];
	groups: readonly ParamGroup[];
	sectionKey: string;
}) {
	return (
		<div className="flex flex-col">
			<ElementParamsTab element={element} trackId={trackId} paramKeys={main} sectionKey={sectionKey} />
			{groups.map(({ id, label, keys, isOpen = false }) => (
				<Section
					key={id}
					collapsible
					defaultOpen={isOpen}
					sectionKey={`${element.id}:${sectionKey}-${id}-group`}
					showTopBorder
					showBottomBorder={false}
				>
					<SectionHeader>
						<SectionTitle>{label}</SectionTitle>
					</SectionHeader>
					<SectionContent className="p-0">
						<ElementParamsTab element={element} trackId={trackId} paramKeys={keys} sectionKey={`${sectionKey}-${id}`} />
					</SectionContent>
				</Section>
			))}
		</div>
	);
}
