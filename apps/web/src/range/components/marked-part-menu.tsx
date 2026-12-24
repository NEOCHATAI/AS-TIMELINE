import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { clearMarks, extractMarked, liftMarked } from "../actions";
import { getMarkedRange } from "../read";

/** What can be done with the marked part. Only there while something is marked. */
export function MarkedPartMenu() {
	const editor = useEditor();
	const hasPart = useEditor((e) => getMarkedRange({ editor: e }) !== null);
	if (!hasPart) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="sm" className="gap-1 px-2 text-xs" title="What to do with the marked part">
					Marked part
					<HugeiconsIcon icon={ArrowDown01Icon} />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem onClick={() => attempt(() => extractMarked({ editor }))}>Delete and close the gap</DropdownMenuItem>
				<DropdownMenuItem onClick={() => attempt(() => liftMarked({ editor }))}>Delete and leave the gap</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={() => clearMarks({ editor })}>Clear marks</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
