"use client";

import { Image01Icon, ImageAdd01Icon, SwatchIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { useEditor } from "@/editor/use-editor";
import { type FilmedClip, gradeTargets, isFilmed } from "@/grading/actions";
import { runGradingJob, stopGradingJob } from "@/grading/run";
import { useGradingWork } from "@/grading/work-store";
import { clipsAt } from "@/timeline/edit-targets";
import { applyMatch, type MatchReference, type PreparedMatch, prepareMatch, previewMatch } from "../actions";

/** Pick a clip, the frame on screen or a picture, and the selected clips take on its look. */
export function MatchPopover({ disabled }: { disabled: boolean }) {
	const [matched, setMatched] = useState<PreparedMatch[] | null>(null);
	const [strength, setStrength] = useState(100);
	const isWorking = useGradingWork(({ job }) => job?.kind === "match");

	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button variant="ghost" size="sm" disabled={disabled && !isWorking}>
					<HugeiconsIcon icon={SwatchIcon} />
					Match
				</Button>
			</PopoverTrigger>
			<PopoverContent side="top" align="end" className="w-80 p-3" aria-label="Match the look of another clip">
				<MatchPanel matched={matched} setMatched={setMatched} strength={strength} setStrength={setStrength} />
			</PopoverContent>
		</Popover>
	);
}

function MatchPanel({
	matched,
	setMatched,
	strength,
	setStrength,
}: {
	matched: PreparedMatch[] | null;
	setMatched: (matched: PreparedMatch[] | null) => void;
	strength: number;
	setStrength: (strength: number) => void;
}) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveSceneOrNull()?.tracks);
	useEditor((e) => e.selection.getSelectedElements());
	const share = useGradingWork(({ job }) => (job?.kind === "match" ? job.share : null));
	const fileInput = useRef<HTMLInputElement>(null);
	if (!tracks) return null;

	const targets = new Set(gradeTargets({ editor }).map(({ elementId }) => elementId));
	const others = [...tracks.overlay, tracks.main]
		.flatMap((track): FilmedClip[] => track.elements.filter(isFilmed))
		.filter(({ id }) => !targets.has(id))
		.sort((a, b) => a.startTime - b.startTime);
	const assets = new Map(editor.media.getAssets().map((asset) => [asset.id, asset]));
	// Only while the clips it was worked out for are still the selected ones.
	const adjustable = matched?.length && matched.length === targets.size && matched.every(({ clipId }) => targets.has(clipId)) ? matched : null;

	const matchTo = async (reference: MatchReference) => {
		const prepared = await runGradingJob({ kind: "match", job: (options) => prepareMatch({ editor, reference, ...options }) });
		if (!prepared) return;
		try {
			applyMatch({ editor, prepared, strength: 100 });
			setMatched(prepared);
			setStrength(100);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That didn't work.");
		}
	};
	const matchToFrame = () => {
		const time = editor.playback.getCurrentTime();
		const shown = new Set(clipsAt({ tracks, time: time + 1 }).map(({ elementId }) => elementId));
		const clip = others.find(({ id }) => shown.has(id));
		if (clip) void matchTo({ kind: "clip", clipId: clip.id, time });
		else toast.info("Move the playhead to a frame of another clip first.");
	};

	if (share !== null) {
		return (
			<div className="flex flex-col gap-3">
				<p className="text-sm">Comparing the pictures</p>
				<Progress value={share * 100} aria-label="Comparing the pictures" />
				<Button variant="secondary" size="sm" onClick={stopGradingJob}>
					Stop
				</Button>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-3">
			<p className="text-muted-foreground text-xs">Pick what the selected {targets.size > 1 ? "clips" : "clip"} should look like.</p>
			{others.length > 0 && (
				<ScrollArea className="max-h-44">
					<ul className="grid grid-cols-4 gap-1.5">
						{others.map((clip) => {
							const asset = assets.get(clip.mediaId);
							const picture = asset?.thumbnailUrl ?? (clip.type === "image" ? asset?.url : undefined);
							return (
								<li key={clip.id}>
									<button
										type="button"
										title={clip.name}
										aria-label={`Match to ${clip.name}`}
										className="bg-muted focus-visible:ring-ring hover:ring-primary relative block aspect-video w-full overflow-hidden rounded-md hover:ring-2 focus-visible:ring-2 focus-visible:outline-hidden"
										onClick={() => void matchTo({ kind: "clip", clipId: clip.id })}
									>
										{picture ? (
											<Image src={picture} alt="" fill sizes="5rem" loading="lazy" className="object-cover" unoptimized />
										) : (
											<span className="block truncate px-1 text-[0.625rem]">{clip.name}</span>
										)}
									</button>
								</li>
							);
						})}
					</ul>
				</ScrollArea>
			)}
			<div className="flex gap-1.5">
				<Button variant="secondary" size="sm" className="flex-1" disabled={others.length === 0} onClick={matchToFrame}>
					<HugeiconsIcon icon={Image01Icon} />
					Frame on screen
				</Button>
				<Button variant="secondary" size="sm" className="flex-1" onClick={() => fileInput.current?.click()}>
					<HugeiconsIcon icon={ImageAdd01Icon} />
					Picture
				</Button>
				<input
					ref={fileInput}
					type="file"
					accept="image/*"
					className="hidden"
					aria-label="Picture to match to"
					onChange={(event) => {
						const file = event.target.files?.[0];
						event.target.value = "";
						if (file) void matchTo({ kind: "picture", file });
					}}
				/>
			</div>
			{adjustable && (
				<div className="flex items-center gap-3">
					<span className="text-xs">Strength</span>
					<Slider
						aria-label="Strength"
						value={[strength]}
						onValueChange={([next]) => {
							setStrength(next);
							previewMatch({ editor, prepared: adjustable, strength: next });
						}}
						onValueCommit={() => editor.timeline.commitPreview()}
					/>
					<span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{strength}%</span>
				</div>
			)}
		</div>
	);
}
