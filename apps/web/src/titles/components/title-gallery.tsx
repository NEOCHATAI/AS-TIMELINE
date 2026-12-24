"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useEditor } from "@/editor/use-editor";
import { cn } from "@/utils/ui";
import { insertTitleTemplate } from "../insert";
import type { TitleCategory, TitleTemplate } from "../spec";
import { TITLE_CATEGORIES, TITLE_TEMPLATES } from "../templates";
import { titlePainter } from "../thumbnail";
import type { CanvasSize } from "../types";
import { PresetTile } from "./preset-tile";

export const GALLERY_GRID = "grid grid-cols-[repeat(auto-fill,minmax(8.2rem,1fr))] gap-x-2.5 gap-y-3";

export function matchesTitle({ template, query }: { template: TitleTemplate; query: string }): boolean {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const text = [template.name, template.category, ...(template.keywords ?? [])].join(" ").toLowerCase();
	return words.every((word) => text.includes(word));
}

export function TitleGallery() {
	const editor = useEditor();
	const canvas = useEditor((e) => e.project.getActive().settings.canvasSize);
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState<TitleCategory | "All">("All");
	const [isInserting, setIsInserting] = useState(false);

	const found = TITLE_TEMPLATES.filter((template) => (category === "All" || template.category === category) && matchesTitle({ template, query }));
	const groups = TITLE_CATEGORIES.map((name) => ({ name, templates: found.filter((template) => template.category === name) })).filter(({ templates }) => templates.length > 0);

	const insert = async (template: TitleTemplate) => {
		setIsInserting(true);
		try {
			await insertTitleTemplate({ editor, templateId: template.id });
		} catch (error) {
			toast.error("The title could not be added", { description: error instanceof Error ? error.message : undefined });
		} finally {
			setIsInserting(false);
		}
	};

	return (
		<div className="flex flex-col gap-3">
			<Input
				size="sm"
				value={query}
				placeholder="Search titles"
				aria-label="Search titles"
				showClearIcon
				onClear={() => setQuery("")}
				onChange={(event) => setQuery(event.target.value)}
			/>
			<div className="scrollbar-hidden -mx-3 flex gap-1.5 overflow-x-auto px-3" role="group" aria-label="Title categories">
				{(["All", ...TITLE_CATEGORIES] as const).map((name) => (
					<button
						key={name}
						type="button"
						aria-pressed={category === name}
						onClick={() => setCategory(name)}
						className={cn(
							"h-6 shrink-0 rounded-full px-2.5 text-[0.7rem] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary/50",
							category === name ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground hover:text-foreground",
						)}
					>
						{name}
					</button>
				))}
			</div>
			{groups.length === 0 && <p className="text-muted-foreground py-8 text-center text-xs">No title matches “{query}”.</p>}
			{groups.map((group) => (
				<section key={group.name} className="flex flex-col gap-2">
					{category === "All" && <h3 className="text-muted-foreground text-xs">{group.name}</h3>}
					<div className={GALLERY_GRID}>
						{group.templates.map((template) => (
							<TitleTile key={template.id} template={template} canvas={canvas} isDisabled={isInserting} onSelect={() => void insert(template)} />
						))}
					</div>
				</section>
			))}
		</div>
	);
}

function TitleTile({ template, canvas, isDisabled, onSelect }: { template: TitleTemplate; canvas: CanvasSize; isDisabled: boolean; onSelect: () => void }) {
	const { width, height } = canvas;
	const prepare = useMemo(() => () => titlePainter({ template, canvas: { width, height } }), [template, width, height]);
	return (
		<PresetTile
			name={template.name}
			testId={`title-${template.id}`}
			prepare={prepare}
			seconds={template.seconds}
			poster={template.poster ?? template.seconds / 2}
			isDisabled={isDisabled}
			onSelect={onSelect}
		/>
	);
}
