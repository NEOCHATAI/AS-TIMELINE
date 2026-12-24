"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cancelCountdown } from "../recorder";
import { useRecording } from "../store";

/** Three, two, one, over everything else. Escape calls it off. */
export function Countdown() {
	const phase = useRecording((state) => state.phase);
	const count = useRecording((state) => state.count);
	const isCounting = phase === "countdown";

	useEffect(() => {
		if (!isCounting) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			cancelCountdown();
		};
		window.addEventListener("keydown", onKeyDown, { capture: true });
		return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
	}, [isCounting]);

	if (!isCounting) return null;
	return createPortal(
		<div className="pointer-events-none fixed inset-0 z-100 flex items-center justify-center">
			<div role="status" aria-live="assertive" className="glass relative flex size-36 flex-col items-center justify-center rounded-full">
				<span key={count} className="text-6xl font-semibold tabular-nums motion-safe:animate-[pop-in_220ms_ease-out]">
					{count}
				</span>
				<span className="text-muted-foreground text-xs">Get ready</span>
			</div>
		</div>,
		document.body,
	);
}
