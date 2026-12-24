"use client";

import { AspectRatioIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { startReframe, stopReframe } from "../run";
import { canvasFor, isSameShape, REFRAME_SHAPES, type ReframeShape } from "../shapes";
import { useReframeWork } from "../work-store";

const USES: Record<ReframeShape, string> = {
	"9:16": "For TikTok, Reels and Shorts",
	"4:5": "For the Instagram and Facebook feed",
	"1:1": "Square, for any feed",
};

/** Turns the timeline on screen into another shape, in a copy. */
export function ReframePopover() {
	const [isOpen, setIsOpen] = useState(false);
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger asChild>
				<Button variant="ghost" size="icon" aria-label="Change shape" title="Make a copy in another shape">
					<HugeiconsIcon icon={AspectRatioIcon} />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-72 p-3" aria-label="Make a copy in another shape">
				<ReframePanel onDone={() => setIsOpen(false)} />
			</PopoverContent>
		</Popover>
	);
}

function ReframePanel({ onDone }: { onDone: () => void }) {
	const editor = useEditor();
	const canvas = useEditor((e) => e.project.getActiveOrNull()?.settings.canvasSize);
	const share = useReframeWork((state) => state.share);
	const shapes = canvas ? REFRAME_SHAPES.filter((shape) => !isSameShape(canvasFor({ shape, from: canvas }), canvas)) : REFRAME_SHAPES;
	const [picked, setPicked] = useState<ReframeShape>("9:16");
	const shape = shapes.includes(picked) ? picked : shapes[0];

	if (share !== null) {
		return (
			<div className="flex flex-col gap-3">
				<p className="text-xs" aria-live="polite">
					Looking for what matters in each clip
				</p>
				<Progress value={share * 100} aria-label="Progress" />
				<Button variant="secondary" size="sm" onClick={stopReframe}>
					Stop
				</Button>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-3">
			<p className="text-muted-foreground text-xs">Makes a copy in another shape. Each clip fills the picture and follows the person or the action in it, and titles move to where they can be read.</p>
			<Segmented label="Shape" value={shape} onChange={setPicked} items={shapes.map((value) => ({ value, label: value, title: USES[value] }))} />
			<p className="text-muted-foreground text-xs">{USES[shape]}</p>
			<Button
				size="sm"
				onClick={() =>
					void startReframe({ editor, shape }).then((result) => {
						if (result) onDone();
					})
				}
			>
				Make a copy
			</Button>
		</div>
	);
}
