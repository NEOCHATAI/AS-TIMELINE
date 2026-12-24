"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { TitleGallery } from "@/titles/components/title-gallery";
import { addText } from "../apply";
import { AnimationGallery, LookGallery } from "./preset-galleries";

const VIEWS = [
	{ value: "titles", label: "Titles" },
	{ value: "styles", label: "Styles" },
	{ value: "animate", label: "Animate" },
] as const;

export function TextView() {
	const editor = useEditor();
	const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("titles");

	return (
		<PanelView
			title="Titles"
			contentClassName="flex flex-col gap-3"
			actions={
				<div className="flex items-center gap-1.5">
					<Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => addText({ editor })}>
						<Plus className="size-3.5" />
						Add text
					</Button>
				</div>
			}
		>
			<Segmented label="Text presets" value={view} onChange={setView} items={VIEWS} />
			{view === "titles" && <TitleGallery />}
			{view === "styles" && <LookGallery />}
			{view === "animate" && <AnimationGallery />}
		</PanelView>
	);
}
