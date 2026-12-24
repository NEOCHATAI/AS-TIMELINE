"use client";

import { useEffect, useRef } from "react";
import { dbToPosition } from "@/audio-fx/components/fader-scale";
import { onMeterFrame } from "@/audio-fx/components/level-meter";
import { gainToDb } from "@/audio-fx/dsp/levels";
import { cn } from "@/utils/ui";

const FALL_DB_PER_SECOND = 40;

const colours = `linear-gradient(to right, var(--constructive) 0 ${dbToPosition(-12) * 100}%, var(--caution) 0 ${dbToPosition(-1) * 100}%, var(--destructive) 0)`;

/** How loud the microphone is right now, drawn straight to the element. */
export function LevelBar({ read, className }: { read: () => number; className?: string }) {
	const bar = useRef<HTMLSpanElement>(null);
	const readLevel = useRef(read);
	useEffect(() => {
		readLevel.current = read;
	}, [read]);

	useEffect(() => {
		let shown = -120;
		return onMeterFrame((_now, elapsed) => {
			shown = Math.max(gainToDb(readLevel.current()), shown - FALL_DB_PER_SECOND * elapsed, -120);
			if (bar.current) bar.current.style.clipPath = `inset(0 ${(1 - dbToPosition(shown)) * 100}% 0 0)`;
		});
	}, []);

	return (
		<span role="img" aria-label="Microphone level" className={cn("bg-muted relative block h-1.5 overflow-hidden rounded-full", className)}>
			<span ref={bar} className="absolute inset-0" style={{ background: colours, clipPath: "inset(0 100% 0 0)" }} />
		</span>
	);
}
