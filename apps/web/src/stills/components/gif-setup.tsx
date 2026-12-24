import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import { Picker, Problem, Row } from "@/export/components/fields";
import { markedRange, type TimeRange } from "@/range/marks";
import { getMarks } from "@/range/read";
import { TICKS_PER_SECOND } from "@/wasm";
import { GIF_RATES, GIF_WIDTHS, gifSize } from "../gif/settings";
import { useGifExport } from "../gif/store";

/** From here on people should know that a GIF is the wrong tool. */
const LONG_SECONDS = 20;

export function GifSetup({
	error,
	onExport,
}: {
	error: string | null;
	onExport: (options: { width: number; fps: number; range?: TimeRange }) => void;
}) {
	const { width, fps } = useGifExport();
	const canvas = useEditor((e) => e.project.getActive().settings.canvasSize);
	const total = useEditor((e) => e.timeline.getTotalDuration());
	const marks = useEditor((e) => getMarks({ editor: e }));
	const marked = markedRange({ marks, duration: total });
	const [isMarkedOnly, setIsMarkedOnly] = useState(true);
	const range = (isMarkedOnly && marked) || undefined;

	const widths = GIF_WIDTHS.filter((option) => option <= canvas.width);
	const options = widths.length > 0 ? widths : [canvas.width];
	const chosen = options.includes(width) ? width : (options.at(-1) ?? canvas.width);
	const seconds = (range ? range.end - range.start : total) / TICKS_PER_SECOND;
	const sizeLabel = (option: number) => {
		const size = gifSize({ canvas, width: option });
		return `${size.width} × ${size.height}`;
	};

	return (
		<>
			<div className="group-card divide-border flex flex-col divide-y text-xs">
				<Row label="Size">
					<Picker
						label="Size"
						value={String(chosen)}
						options={options.map((option) => ({ value: String(option), label: sizeLabel(option) }))}
						onChange={(value) => useGifExport.setState({ width: Number(value) })}
					/>
				</Row>
				<Row label="Pictures per second">
					<Picker
						label="Pictures per second"
						value={String(fps)}
						options={GIF_RATES.map((rate) => ({ value: String(rate), label: String(rate) }))}
						onChange={(value) => useGifExport.setState({ fps: Number(value) })}
					/>
				</Row>
				{marked && (
					<Row label="Only the marked part">
						<Switch aria-label="Only the marked part" checked={isMarkedOnly} onCheckedChange={setIsMarkedOnly} />
					</Row>
				)}
			</div>
			{error && <Problem>{error}</Problem>}
			<div className="flex items-center justify-between gap-3">
				<p className="text-muted-foreground text-xs leading-relaxed">
					{seconds > LONG_SECONDS
						? "Long GIFs get very big. Mark a part of a few seconds with I and O first."
						: "Repeats for ever, without sound."}
				</p>
				<Button disabled={total === 0} onClick={() => onExport({ width: chosen, fps, range })}>
					{total === 0 ? "Nothing to export" : "Save GIF"}
				</Button>
			</div>
		</>
	);
}
