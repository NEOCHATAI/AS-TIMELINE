"use client";

import { ArrowDown01Icon, Mic01Icon, StopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useEditor } from "@/editor/use-editor";
import { cn } from "@/utils/ui";
import { formatElapsed } from "../placement";
import { cancelCountdown, recordingLevel, stopRecording, toggleRecording } from "../recorder";
import { useRecording } from "../store";
import { Countdown } from "./countdown";
import { LevelBar } from "./level-bar";
import { MicrophoneSettings } from "./microphone-settings";

/** Records your voice onto the timeline at the playhead. */
export function RecordButton() {
	const editor = useEditor();
	const phase = useRecording((state) => state.phase);
	const isRecording = phase === "recording";
	const isWaiting = phase === "starting" || phase === "countdown";
	const label = isRecording ? "Stop recording" : isWaiting ? "Cancel recording" : "Record your voice";

	useEffect(
		() => () => {
			// Leaving the editor: keep what was said, forget what wasn't begun.
			cancelCountdown();
			stopRecording();
		},
		[],
	);

	return (
		<div className="flex items-center">
			<Tooltip delayDuration={200}>
				<TooltipTrigger asChild>
					<Button
						aria-label={label}
						data-testid="record-voice"
						variant={isRecording ? "destructive" : isWaiting ? "secondary" : "ghost"}
						size="icon"
						disabled={phase === "saving"}
						onClick={(event) => {
							// Otherwise the space bar presses this again instead of play.
							event.currentTarget.blur();
							toggleRecording({ editor });
						}}
						className={cn("h-7.5 min-w-7.5 w-auto", !isRecording && !isWaiting && "text-foreground/85", isRecording && "gap-1.5 px-2.5")}
					>
						<HugeiconsIcon icon={isRecording ? StopIcon : Mic01Icon} />
						{isRecording && <Elapsed />}
					</Button>
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</Tooltip>
			<Popover>
				<PopoverTrigger asChild>
					<Button aria-label="Microphone settings" variant="ghost" size="icon" className="text-muted-foreground h-7.5 w-4.5">
						<HugeiconsIcon icon={ArrowDown01Icon} className="!size-3" />
					</Button>
				</PopoverTrigger>
				<PopoverContent align="start" className="w-68">
					<MicrophoneSettings />
				</PopoverContent>
			</Popover>
			<Countdown />
		</div>
	);
}

function Elapsed() {
	const startedAtMs = useRecording((state) => state.startedAtMs);
	const [seconds, setSeconds] = useState(0);

	useEffect(() => {
		const update = () => setSeconds((performance.now() - startedAtMs) / 1000);
		update();
		const timer = setInterval(update, 250);
		return () => clearInterval(timer);
	}, [startedAtMs]);

	return (
		<>
			<span className="text-xs tabular-nums">{formatElapsed({ seconds })}</span>
			<LevelBar read={recordingLevel} className="w-8 bg-black/25" />
		</>
	);
}
