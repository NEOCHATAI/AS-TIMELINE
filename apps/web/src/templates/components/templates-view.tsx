"use client";

import { ArrowLeft, MoreHorizontal } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useEditor } from "@/editor/use-editor";
import { GALLERY_GRID } from "@/titles/components/title-gallery";
import { listTemplates } from "../apply";
import { TEMPLATE_EXTENSION } from "../saved/format";
import { useOwnTemplates } from "../saved/store";
import { importTemplates } from "./actions";
import { ClipPicker } from "./clip-picker";
import { SaveForm } from "./save-form";
import { TemplateTile } from "./template-tile";

/** Ready-made edits: pick one, pick your clips, change what you like. */
export function TemplatesView() {
	const canvas = useEditor((e) => e.project.getActive().settings.canvasSize);
	const own = useOwnTemplates((state) => state.templates);
	const templates = useMemo(() => listTemplates({ own }), [own]);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const files = useRef<HTMLInputElement>(null);
	const picked = templates.find(({ id }) => id === pickedId);

	if (picked) {
		return (
			<PanelView
				title={picked.name}
				actions={
					<Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => setPickedId(null)}>
						<ArrowLeft className="size-3.5" />
						All templates
					</Button>
				}
			>
				<ClipPicker key={picked.id} template={picked} onDone={() => setPickedId(null)} />
			</PanelView>
		);
	}

	const groups = [
		{ name: "My templates", items: templates.filter(({ isOwn }) => isOwn) },
		{ name: "Ready-made", items: templates.filter(({ isOwn }) => !isOwn) },
	].filter(({ items }) => items.length > 0);
	return (
		<PanelView
			title="Templates"
			actions={
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="ghost" size="icon" aria-label="More for templates">
							<MoreHorizontal className="size-4" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onClick={() => setIsSaving(true)}>Save timeline as template</DropdownMenuItem>
						<DropdownMenuItem onClick={() => files.current?.click()}>Add template from file</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			}
		>
			<input
				ref={files}
				type="file"
				multiple
				accept={`.${TEMPLATE_EXTENSION}`}
				className="hidden"
				aria-label="Template files"
				onChange={(event) => {
					void importTemplates({ files: [...(event.target.files ?? [])] });
					event.target.value = "";
				}}
			/>
			<div className="flex flex-col gap-4">
				{isSaving ? <SaveForm onDone={() => setIsSaving(false)} /> : <p className="text-muted-foreground text-xs">Pick a template, then your clips. You can change everything afterwards.</p>}
				{groups.map(({ name, items }) => (
					<section key={name} className="flex flex-col gap-2">
						{groups.length > 1 && <h3 className="text-muted-foreground text-xs">{name}</h3>}
						<div className={GALLERY_GRID}>
							{items.map((template) => (
								<TemplateTile key={template.id} template={template} canvas={canvas} onSelect={() => setPickedId(template.id)} />
							))}
						</div>
					</section>
				))}
			</div>
		</PanelView>
	);
}
