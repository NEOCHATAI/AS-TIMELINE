"use client";

import { MoreHorizontal } from "lucide-react";
import { useMemo } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PresetTile } from "@/titles/components/preset-tile";
import type { CanvasSize } from "@/titles/types";
import type { TemplateInfo } from "../apply";
import { PREVIEW_POSTER, PREVIEW_SECONDS, templatePainter } from "../previews";
import { deleteTemplate, exportTemplate } from "./actions";

export function TemplateTile({ template, canvas, onSelect }: { template: TemplateInfo; canvas: CanvasSize; onSelect: () => void }) {
	const { id, name, slots, isOwn } = template;
	const { width, height } = canvas;
	const prepare = useMemo(() => () => templatePainter({ templateId: id, slots, canvas: { width, height } }), [id, slots, width, height]);
	return (
		<div className="group/template relative min-w-0">
			<PresetTile name={name} testId={`template-${id}`} prepare={prepare} seconds={PREVIEW_SECONDS} poster={PREVIEW_POSTER} onSelect={onSelect} />
			{isOwn && (
				<DropdownMenu>
					<DropdownMenuTrigger
						aria-label={`More for ${name}`}
						className="glass absolute top-1 right-1 flex size-5 cursor-pointer items-center justify-center rounded-full opacity-0 group-hover/template:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
					>
						<MoreHorizontal className="size-3.5" />
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onClick={() => exportTemplate({ id })}>Save as file</DropdownMenuItem>
						<DropdownMenuItem variant="destructive" onClick={() => deleteTemplate({ id })}>
							Delete
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</div>
	);
}
