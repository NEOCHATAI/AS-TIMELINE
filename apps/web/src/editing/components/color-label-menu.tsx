"use client";

import { Tag01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MouseEvent } from "react";
import {
	ContextMenuPortal,
	ContextMenuRadioGroup,
	ContextMenuRadioItem,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { useEditor } from "@/editor/use-editor";
import { labelClips } from "../actions";
import { COLOR_LABELS } from "../labels";
import { attempt } from "./attempt";

const NONE = "none";
const stayInMenu = (event: MouseEvent) => event.stopPropagation();

/** The colours a clip can have on the timeline, for its right-click menu. */
export function ColorLabelMenu({ label }: { label: string | undefined }) {
	const editor = useEditor();
	const pick = (id: string) => attempt(() => labelClips({ editor, label: id === NONE ? null : id }));
	return (
		<ContextMenuSub>
			<ContextMenuSubTrigger className="gap-1" icon={<HugeiconsIcon icon={Tag01Icon} />} onClick={stayInMenu}>
				Color label
			</ContextMenuSubTrigger>
			<ContextMenuPortal>
				<ContextMenuSubContent className="min-w-36" onClick={stayInMenu}>
					<ContextMenuRadioGroup value={label ?? NONE} onValueChange={pick}>
						<ContextMenuRadioItem value={NONE}>None</ContextMenuRadioItem>
						{COLOR_LABELS.map(({ id, name, color }) => (
							<ContextMenuRadioItem key={id} value={id}>
								<span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
								{name}
							</ContextMenuRadioItem>
						))}
					</ContextMenuRadioGroup>
				</ContextMenuSubContent>
			</ContextMenuPortal>
		</ContextMenuSub>
	);
}