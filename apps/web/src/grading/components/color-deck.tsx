"use client";

import { ColorPickerIcon, Copy01Icon, Copy02Icon, EyeIcon, FloppyDiskIcon, MagicWand01Icon, PaintBrush01Icon, RotateLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { toast } from "sonner";
import { CurveEditor } from "@/components/editor/panels/properties/components/curve-editor";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Segmented } from "@/components/ui/segmented";
import { MatchPopover } from "@/color-match/components/match-popover";
import { useEditor } from "@/editor/use-editor";
import { effectsRegistry } from "@/effects";
import { generateUUID } from "@/utils/id";
import { cn } from "@/utils/ui";
import { copyGradeTo, gradeSameSource, gradeTargets, isFilmed } from "../actions";
import { useGradeStore } from "../grade-store";
import { startAutoColor, stopGradingJob } from "../run";
import { type Grade, useGrade } from "../use-grade";
import { useGradingWork } from "../work-store";
import { ColorWheel } from "./color-wheel";

type Tool = "curves" | "range" | "finish";

const LIGHT = ["exposure", "contrast", "highlights", "shadows", "whites", "blacks"];
const COLOR = ["temperature", "tint", "saturation", "vibrance"];

/** Everything a grade needs in one place: light, colour, wheels, curves, one-colour fixes, finish. */
export function ColorDeck() {
	const grade = useGrade();
	const [tool, setTool] = useState<Tool>("curves");
	const [basics, setBasics] = useState<"light" | "color">("light");
	const wheels = grade.get("color-wheels");
	const isOff = !grade.target;

	const wheel = (label: string, prefix: "sh" | "md" | "hi") => (
		<ColorWheel
			label={label}
			disabled={isOff}
			hue={Number(wheels[`${prefix}Hue`])}
			amount={Number(wheels[`${prefix}Amt`])}
			level={Number(wheels[`${prefix}Lvl`])}
			onPreview={({ hue, amount, level }) =>
				grade.preview("color-wheels", { [`${prefix}Hue`]: hue, [`${prefix}Amt`]: amount, [`${prefix}Lvl`]: level })
			}
			onCommit={grade.commit}
		/>
	);

	return (
		<section className="panel flex h-full flex-col overflow-hidden" aria-label="Color" data-testid="color-deck">
			<DeckBar grade={grade} />
			<div className="grid min-h-0 flex-1 grid-cols-[minmax(15rem,1.15fr)_minmax(20rem,1.5fr)_minmax(16rem,1fr)] gap-5 px-4 pb-3">
				<div className="flex min-h-0 flex-col gap-2">
					<Segmented
						label="Basic correction"
						value={basics}
						onChange={setBasics}
						items={[
							{ value: "light", label: "Light" },
							{ value: "color", label: "Color" },
						]}
					/>
					<ScrollArea className="scrollbar-hidden min-h-0 flex-1">
						{basics === "color" && <GreyPicker grade={grade} />}
						<Params grade={grade} type="grade-basic" keys={basics === "light" ? LIGHT : COLOR} />
					</ScrollArea>
				</div>
				<div className="flex min-h-0 items-center">
					<div className="grid w-full grid-cols-3 gap-5">
						{wheel("Shadows", "sh")}
						{wheel("Midtones", "md")}
						{wheel("Highlights", "hi")}
					</div>
				</div>
				<div className="flex min-h-0 flex-col gap-2">
					<Segmented
						label="Colour tool"
						value={tool}
						onChange={setTool}
						items={[
							{ value: "curves", label: "Curves" },
							{ value: "range", label: "One color" },
							{ value: "finish", label: "Finish" },
						]}
					/>
					{tool === "curves" && (
						<div className="flex min-h-0 flex-1 justify-center">
							<CurveEditor
								isFitted
								value={String(grade.get("curves").curves)}
								onPreview={(curves) => grade.preview("curves", { curves })}
								onCommit={grade.commit}
							/>
						</div>
					)}
					<ScrollArea className={cn("scrollbar-hidden min-h-0 flex-1", tool === "curves" && "hidden")}>
						{tool === "range" && <Params grade={grade} type="hsl-secondary" />}
						{tool === "finish" && (
							<>
								<Params grade={grade} type="look" title="LUT" keys={["lut", "intensity"]} />
								<Params grade={grade} type="vignette-pro" title="Vignette" />
								<Params grade={grade} type="film-grain-pro" title="Film grain" keys={["amount", "size", "rough"]} fallback={{ amount: 0 }} />
							</>
						)}
					</ScrollArea>
				</div>
			</div>
		</section>
	);
}

function Params({
	grade,
	type,
	keys,
	title,
	fallback,
}: {
	grade: Grade;
	type: string;
	keys?: string[];
	title?: string;
	/** What to show for a tool that isn't on the clip yet and whose defaults would change it. */
	fallback?: Record<string, number>;
}) {
	const params = effectsRegistry.get(type).params.filter((param) => !keys || keys.includes(param.key));
	const isOnClip = grade.target?.element.effects?.some((effect) => effect.type === type) ?? false;
	const values = isOnClip ? grade.get(type) : { ...grade.get(type), ...fallback };
	const ordered = keys ? keys.flatMap((key) => params.find((param) => param.key === key) ?? []) : params;
	return (
		<fieldset disabled={!grade.target} className="flex flex-col gap-0.5 pb-2 disabled:opacity-45">
			{title && <legend className="pt-1 pb-0.5 text-xs font-semibold">{title}</legend>}
			{ordered.map((param) => (
				<PropertyParamField
					key={param.key}
					param={param}
					value={values[param.key] ?? param.default}
					onPreview={(value) =>
						grade.preview(type, { ...(isOnClip ? {} : fallback), ...(type === "look" && param.key === "lut" ? { look: "none" } : {}), [param.key]: value })
					}
					onCommit={grade.commit}
				/>
			))}
		</fieldset>
	);
}

/** White balance from something in the picture that should be grey or white. */
function GreyPicker({ grade }: { grade: Grade }) {
	const { pickingOn, setPickingOn } = useGradingWork();
	const element = grade.target?.element;
	const isPicking = !!element && pickingOn === element.id;
	return (
		<div className="flex flex-col gap-1 pb-1.5">
			<Button
				variant="secondary"
				size="sm"
				className="self-start"
				disabled={!isFilmed(element)}
				aria-pressed={isPicking}
				onClick={() => element && setPickingOn(isPicking ? null : element.id)}
			>
				<HugeiconsIcon icon={ColorPickerIcon} />
				{isPicking ? "Cancel" : "Pick a grey spot"}
			</Button>
			{isPicking && <p className="text-muted-foreground text-xs">Click something in the preview that should be grey or white.</p>}
		</div>
	);
}

function AutoButton({ grade }: { grade: Grade }) {
	const editor = useEditor();
	const share = useGradingWork(({ job }) => (job?.kind === "auto" ? job.share : null));
	return (
		<Button variant="ghost" size="sm" disabled={share === null && !isFilmed(grade.target?.element)} onClick={() => (share === null ? void startAutoColor(editor) : stopGradingJob())}>
			<HugeiconsIcon icon={MagicWand01Icon} />
			{share === null ? "Auto" : `Stop (${Math.round(share * 100)}%)`}
		</Button>
	);
}

/** Hands the grade of the clip being graded on to others, keyframes included. */
function ApplyToMenu({ grade, disabled }: { grade: Grade; disabled: boolean }) {
	const editor = useEditor();
	const run = (copy: () => number) => {
		try {
			const count = copy();
			toast.success(count === 1 ? "Grade copied to 1 clip" : `Grade copied to ${count} clips`);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That didn't work.");
		}
	};
	const from = grade.target && { trackId: grade.target.trackId, elementId: grade.target.element.id };
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="sm" disabled={disabled}>
					<HugeiconsIcon icon={Copy02Icon} />
					Apply to
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem disabled={!isFilmed(grade.target?.element)} onSelect={() => from && run(() => gradeSameSource({ editor, from }))}>
					All clips from this file
				</DropdownMenuItem>
				<DropdownMenuItem disabled={grade.count < 2} onSelect={() => from && run(() => copyGradeTo({ editor, from, to: gradeTargets({ editor }) }))}>
					The other selected clips
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function DeckBar({ grade }: { grade: Grade }) {
	const { copied, copy, save, saved } = useGradeStore();
	const hasGrade = grade.steps().length > 0;
	const label = !grade.target
		? "Select a clip to grade it"
		: grade.count > 1
			? `Grading ${grade.count} clips`
			: grade.target.element.name;

	return (
		<div className="flex h-11 shrink-0 items-center justify-between gap-3 pr-2.5 pl-4">
			<p className="text-muted-foreground min-w-0 truncate text-xs">{label}</p>
			<div className="flex items-center gap-1">
				<AutoButton grade={grade} />
				<MatchPopover disabled={!isFilmed(grade.target?.element)} />
				<Button
					variant={grade.isBypassed ? "secondary" : "ghost"}
					size="sm"
					disabled={!grade.target || (!hasGrade && !grade.isBypassed)}
					aria-pressed={grade.isBypassed}
					onClick={() => grade.setBypassed(!grade.isBypassed)}
				>
					<HugeiconsIcon icon={EyeIcon} />
					{grade.isBypassed ? "Showing original" : "Compare"}
				</Button>
				<Button variant="ghost" size="sm" disabled={!hasGrade} onClick={() => { copy(grade.steps()); toast.success("Grade copied"); }}>
					<HugeiconsIcon icon={Copy01Icon} />
					Copy
				</Button>
				<Button variant="ghost" size="sm" disabled={!copied || !grade.target} onClick={() => copied && grade.apply(copied)}>
					<HugeiconsIcon icon={PaintBrush01Icon} />
					Paste
				</Button>
				<ApplyToMenu grade={grade} disabled={!hasGrade} />
				<Button
					variant="ghost"
					size="sm"
					disabled={!hasGrade}
					onClick={() => {
						const name = `My look ${saved.length + 1}`;
						save({ id: generateUUID(), name, steps: grade.steps() });
						toast.success(`Saved as "${name}" in Looks`);
					}}
				>
					<HugeiconsIcon icon={FloppyDiskIcon} />
					Save look
				</Button>
				<Button variant="ghost" size="sm" disabled={!hasGrade && !grade.isBypassed} onClick={() => grade.apply([])}>
					<HugeiconsIcon icon={RotateLeft01Icon} />
					Reset
				</Button>
			</div>
		</div>
	);
}
