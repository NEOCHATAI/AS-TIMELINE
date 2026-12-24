import type { PointerEvent } from "react";
import type { Marks } from "@/range/marks";
import { timeOfFrame } from "../frames";

/** Where it is in the file. The marked part is shaded. */
export function ScrubBar({
	frame,
	lastFrame,
	fps,
	total,
	marks,
	valueText,
	onSeek,
}: {
	frame: number;
	lastFrame: number;
	fps: number;
	/** Length of the file, in ticks. */
	total: number;
	marks: Marks;
	valueText: string;
	onSeek: (frame: number) => void;
}) {
	const percent = (time: number) => (total > 0 ? Math.min(100, (time / total) * 100) : 0);
	const hasMarks = marks.in !== undefined || marks.out !== undefined;
	const from = percent(marks.in ?? 0);
	const to = percent(marks.out ?? total);

	const seekTo = ({ clientX, currentTarget }: PointerEvent<HTMLDivElement>) => {
		const { left, width } = currentTarget.getBoundingClientRect();
		const share = width > 0 ? Math.max(0, Math.min(1, (clientX - left) / width)) : 0;
		onSeek(Math.min(lastFrame, Math.floor(share * (lastFrame + 1))));
	};

	return (
		<div
			role="slider"
			tabIndex={0}
			aria-label="Position in the file"
			aria-valuemin={0}
			aria-valuemax={lastFrame}
			aria-valuenow={frame}
			aria-valuetext={valueText}
			className="focus-visible:ring-ring relative h-6 cursor-pointer touch-none rounded-md focus-visible:outline-hidden focus-visible:ring-2"
			onPointerDown={(event) => {
				if (event.button !== 0) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				seekTo(event);
			}}
			onPointerMove={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event);
			}}
		>
			<span className="bg-muted absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full" />
			{hasMarks && (
				<span
					className="bg-primary/30 border-primary absolute inset-y-0.5 rounded-sm border-x-2"
					style={{ left: `${from}%`, width: `${Math.max(0, to - from)}%` }}
				/>
			)}
			<span
				className="bg-foreground absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full"
				style={{ left: `${percent(timeOfFrame({ frame, fps }))}%` }}
			/>
		</div>
	);
}
