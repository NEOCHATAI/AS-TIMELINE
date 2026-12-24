import { RepeatIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { getMarkedRange } from "@/range/read";
import { toggleLooping } from "../actions";

export function LoopButton() {
	const editor = useEditor();
	const isLooping = useEditor((e) => e.playback.getIsLooping());
	const hasPart = useEditor((e) => getMarkedRange({ editor: e }) !== null);
	const label = hasPart ? "Loop the marked part" : "Loop";
	return (
		<Button
			variant={isLooping ? "secondary" : "ghost"}
			size="icon"
			onClick={() => toggleLooping({ editor })}
			title={label}
			aria-label={label}
			aria-pressed={isLooping}
		>
			<HugeiconsIcon icon={RepeatIcon} />
		</Button>
	);
}
