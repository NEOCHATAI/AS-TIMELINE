"use client";

import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { useProxies } from "../store";

export function ProxySettings() {
	const { mode, setMode, work, left } = useProxies();
	const name = useEditor((e) => (work ? e.media.getAssets().find(({ id }) => id === work.mediaId)?.name : undefined));
	return (
		<Section sectionKey="light-copies" showTopBorder>
			<SectionHeader>
				<SectionTitle>Smooth preview</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<div className="flex flex-col gap-3">
					<Segmented
						label="Light copies for"
						value={mode}
						onChange={setMode}
						items={[
							{ value: "off", label: "Off" },
							{ value: "big", label: "Big videos", title: "Larger than full HD, such as 4K" },
							{ value: "all", label: "All videos" },
						]}
					/>
					<p className="text-muted-foreground text-xs">
						{work
							? `Making a light copy of ${name ?? "a video"}: ${Math.round(work.share * 100)}%${left > 1 ? `, ${left - 1} more after it` : ""}`
							: "Plays small copies while you edit, for videos this computer struggles with. Exports always use the originals."}
					</p>
				</div>
			</SectionContent>
		</Section>
	);
}
