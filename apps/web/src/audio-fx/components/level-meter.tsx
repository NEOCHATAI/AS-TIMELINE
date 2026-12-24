"use client";

import { useEffect, useRef } from "react";
import { EditorCore } from "@/core";
import { cn } from "@/utils/ui";
import { gainToDb } from "../dsp/levels";
import type { MeterHandle } from "../engine/player";
import { dbToPosition } from "./fader-scale";

const FALL_DB_PER_SECOND = 26;
const HOLD_MS = 1200;
const AMBER_DB = -12;
const RED_DB = -1;

interface Channel {
	level: number;
	hold: number;
	heldAt: number;
}

const createChannel = (): Channel => ({ level: -120, hold: -120, heldAt: 0 });

const colours = `linear-gradient(to top, var(--constructive) 0 ${dbToPosition(AMBER_DB) * 100}%, var(--caution) 0 ${dbToPosition(RED_DB) * 100}%, var(--destructive) 0)`;

/** One loop draws every meter on screen, straight to the elements, so React never re-renders. */
const drawers = new Set<(now: number, elapsed: number) => void>();
let frame = 0;
let lastFrame = 0;

function loop(now: number) {
	const elapsed = Math.min(0.1, (now - lastFrame) / 1000);
	lastFrame = now;
	for (const draw of drawers) draw(now, elapsed);
	frame = drawers.size > 0 ? requestAnimationFrame(loop) : 0;
}

export function onMeterFrame(draw: (now: number, elapsed: number) => void): () => void {
	drawers.add(draw);
	if (frame === 0) {
		lastFrame = performance.now();
		frame = requestAnimationFrame(loop);
	}
	return () => {
		drawers.delete(draw);
	};
}

/** Stereo peak meter with the RMS level inside it and a line that holds the last peak. */
export function LevelMeter({
	id,
	label,
	className,
}: {
	/** Track id, or `MASTER_METER`. */
	id: string;
	label: string;
	className?: string;
}) {
	const root = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const element = root.current;
		if (!element) return;
		const bars = [...element.children].map((bar) => ({
			peak: bar.querySelector<HTMLElement>("[data-peak]"),
			rms: bar.querySelector<HTMLElement>("[data-rms]"),
			hold: bar.querySelector<HTMLElement>("[data-hold]"),
			state: createChannel(),
		}));
		let meter: MeterHandle | null = null;
		let isAsleep = false;

		const stop = onMeterFrame((now, elapsed) => {
			const isPlaying = EditorCore.getInstance().playback.getIsPlaying();
			if (!isPlaying && isAsleep) return;
			// Made on first use, so an open mixer doesn't start the audio device.
			if (isPlaying) meter ??= EditorCore.getInstance().audio.createMeter(id);
			const reading = meter?.read();
			let isMoving = false;
			bars.forEach(({ peak, rms, hold, state }, channel) => {
				const level = gainToDb((channel === 0 ? reading?.peakLeft : reading?.peakRight) ?? 0);
				const average = gainToDb((channel === 0 ? reading?.rmsLeft : reading?.rmsRight) ?? 0);
				state.level = Math.max(level, state.level - FALL_DB_PER_SECOND * elapsed, -120);
				if (level >= state.hold || now - state.heldAt > HOLD_MS) {
					state.heldAt = level >= state.hold ? now : state.heldAt;
					state.hold = Math.max(level, state.hold - FALL_DB_PER_SECOND * elapsed, -120);
				}
				isMoving ||= state.hold > -60;
				if (peak) peak.style.clipPath = `inset(${(1 - dbToPosition(state.level)) * 100}% 0 0 0)`;
				if (rms) rms.style.clipPath = `inset(${(1 - dbToPosition(Math.min(average, state.level))) * 100}% 0 0 0)`;
				if (hold) {
					hold.style.bottom = `${dbToPosition(state.hold) * 100}%`;
					hold.style.opacity = state.hold > -60 ? "1" : "0";
				}
			});
			isAsleep = !isPlaying && !isMoving;
		});
		return () => {
			stop();
			meter?.dispose();
		};
	}, [id]);

	return (
		<div ref={root} role="img" aria-label={label} className={cn("flex gap-0.5", className)}>
			{["left", "right"].map((channel) => (
				<span key={channel} className="bg-muted relative w-1.5 overflow-hidden rounded-full">
					<span
						data-peak
						className="absolute inset-0 opacity-45"
						style={{ background: colours, clipPath: "inset(100% 0 0 0)" }}
					/>
					<span
						data-rms
						className="absolute inset-0"
						style={{ background: colours, clipPath: "inset(100% 0 0 0)" }}
					/>
					<span data-hold className="bg-foreground absolute inset-x-0 h-px opacity-0" />
				</span>
			))}
		</div>
	);
}
