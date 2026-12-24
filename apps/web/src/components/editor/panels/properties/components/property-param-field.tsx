"use client";

import type {
	ParamDefinition,
	NumberParamDefinition,
	ParamValue,
} from "@/params";
import {
	formatNumberForDisplay,
	getFractionDigitsForStep,
	snapToStep,
} from "@/utils/math";
import { SectionField } from "@/components/section";
import { NumberField } from "@/components/ui/number-field";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ColorPicker } from "@/components/ui/color-picker";
import { FontPicker } from "@/components/ui/font-picker";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import type { KeyframeToggleHandler } from "../hooks/use-keyframed-param-property";
import { usePropertyDraft } from "../hooks/use-property-draft";
import { ExpressionButton } from "./expression-button";
import { KeyframeToggle } from "./keyframe-toggle";
import { Textarea } from "@/components/ui/textarea";
import { CurveEditor } from "./curve-editor";
import { LutPicker } from "./lut-picker";

export function PropertyParamField({
	param,
	value: shownValue,
	onPreview,
	onCommit,
	keyframe,
}: {
	param: ParamDefinition;
	value: ParamValue;
	onPreview: (value: ParamValue) => void;
	onCommit: () => void;
	keyframe?: {
		isActive: boolean;
		isDisabled: boolean;
		onToggle: KeyframeToggleHandler;
	};
}) {
	const formula = keyframe?.onToggle.formula;
	// With a formula, the row edits the setting under it; the formula's popover shows the result.
	const value = formula?.ownValue ?? shownValue;
	const isWide = param.type === "text" || param.type === "font";
	const scrub = param.type === "number" ? createLabelScrub({ param, value: Number(value), onPreview, onCommit }) : undefined;
	const reset = () => {
		onPreview(param.default);
		onCommit();
	};
	return (
		<SectionField
			label={param.label}
			inline={!isWide}
			onLabelPointerDown={scrub}
			onLabelDoubleClick={scrub ? reset : undefined}
			beforeLabel={
				keyframe && param.keyframable !== false ? (
					<>
						<KeyframeToggle
							isActive={keyframe.isActive}
							isDisabled={keyframe.isDisabled}
							title={`Toggle ${param.label.toLowerCase()} keyframe`}
							onToggle={keyframe.onToggle}
						/>
						{formula && param.type === "number" && (
							<ExpressionButton param={param} setting={formula} />
						)}
					</>
				) : undefined
			}
		>
			<ParamInput
				param={param}
				value={value}
				onPreview={onPreview}
				onCommit={onCommit}
			/>
		</SectionField>
	);
}

function ParamInput({
	param,
	value,
	onPreview,
	onCommit,
}: {
	param: ParamDefinition;
	value: ParamValue;
	onPreview: (value: ParamValue) => void;
	onCommit: () => void;
}) {
	if (param.type === "number") {
		return (
			<NumberParamField
				param={param}
				value={typeof value === "number" ? value : Number(value)}
				onPreview={onPreview}
				onCommit={onCommit}
			/>
		);
	}

	if (param.type === "boolean") {
		return (
			<Switch
				checked={Boolean(value)}
				onCheckedChange={(checked) => {
					onPreview(checked);
					onCommit();
				}}
			/>
		);
	}

	if (param.type === "select") {
		return (
			<Select
				value={String(value)}
				onValueChange={(selected) => {
					onPreview(selected);
					onCommit();
				}}
			>
				<SelectTrigger className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{param.options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		);
	}

	if (param.type === "color") {
		return (
			<ColorPicker
				value={String(value).replace(/^#/, "").toUpperCase()}
				onChange={(color) => onPreview(`#${color}`)}
				onChangeEnd={(color) => {
					onPreview(`#${color}`);
					onCommit();
				}}
			/>
		);
	}

	if (param.type === "text" && param.widget === "curve") {
		return <CurveEditor value={String(value)} onPreview={onPreview} onCommit={onCommit} />;
	}

	if (param.type === "text" && param.widget === "lut") {
		return <LutPicker value={String(value)} onPreview={onPreview} onCommit={onCommit} />;
	}

	if (param.type === "text") {
		return (
			<Textarea
				value={String(value)}
				onChange={(event) => onPreview(event.currentTarget.value)}
				onBlur={onCommit}
			/>
		);
	}

	if (param.type === "font") {
		return (
			<FontPicker
				defaultValue={String(value)}
				className="h-9"
				onValueChange={(family) => {
					onPreview(family);
					onCommit();
				}}
			/>
		);
	}

	return null;
}

function NumberParamField({
	param,
	value,
	onPreview,
	onCommit,
}: {
	param: NumberParamDefinition;
	value: number;
	onPreview: (value: number) => void;
	onCommit: () => void;
}) {
	const { min, max, step, displayMultiplier = 1 } = param;
	const displayValue = value * displayMultiplier;
	const clampDisplayValue = (nextDisplayValue: number) =>
		Math.max(
			min,
			max !== undefined ? Math.min(max, nextDisplayValue) : nextDisplayValue,
		);

	const previewFromDisplay = (displayVal: number) => {
		const clamped = clampDisplayValue(
			snapToStep({ value: displayVal, step }),
		);
		onPreview(clamped / displayMultiplier);
	};

	const maxFractionDigits = getFractionDigitsForStep({ step });

	const draft = usePropertyDraft({
		displayValue: formatNumberForDisplay({
			value: displayValue,
			maxFractionDigits,
		}),
		parse: (input) => {
			const parsed = parseFloat(input);
			if (Number.isNaN(parsed)) return null;
			return clampDisplayValue(snapToStep({ value: parsed, step }));
		},
		onPreview: previewFromDisplay,
		onCommit,
	});

	const handleReset = () => {
		onPreview(param.default);
		onCommit();
	};

	const field = (
		<NumberField
			className={max === undefined ? "w-24" : "w-[3.6rem] shrink-0 [&_input]:text-right"}
			icon={param.shortLabel}
			value={draft.displayValue}
			dragSensitivity="slow"
			isDefault={value === param.default}
			onFocus={draft.onFocus}
			onChange={draft.onChange}
			onBlur={draft.onBlur}
			onScrub={previewFromDisplay}
			onScrubEnd={onCommit}
			onReset={max === undefined ? handleReset : undefined}
		/>
	);
	if (max === undefined) return field;

	return (
		<>
			<Slider
				className="min-w-0 flex-1"
				aria-label={param.label}
				min={min}
				max={max}
				step={step}
				value={[Math.min(max, Math.max(min, displayValue))]}
				onValueChange={([next]) => previewFromDisplay(next)}
				onValueCommit={onCommit}
				onDoubleClick={handleReset}
			/>
			{field}
		</>
	);
}

/** Dragging a label changes its value; Shift is ten times faster, Alt ten times finer. */
function createLabelScrub({
	param,
	value,
	onPreview,
	onCommit,
}: {
	param: NumberParamDefinition;
	value: number;
	onPreview: (value: number) => void;
	onCommit: () => void;
}) {
	return (event: React.PointerEvent) => {
		if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
		const { min, max, step, displayMultiplier = 1 } = param;
		const perPixel = max !== undefined ? Math.max(step, (max - min) / 400) : Math.max(step, 1);
		const target = event.currentTarget as HTMLElement;
		let current = value * displayMultiplier;
		let hasMoved = false;
		target.setPointerCapture(event.pointerId);
		const move = (moveEvent: PointerEvent) => {
			if (moveEvent.movementX === 0) return;
			hasMoved = true;
			const speed = moveEvent.shiftKey ? 10 : moveEvent.altKey ? 0.1 : 1;
			current = Math.max(min, Math.min(max ?? Number.POSITIVE_INFINITY, current + moveEvent.movementX * perPixel * speed));
			onPreview(snapToStep({ value: current, step }) / displayMultiplier);
		};
		const end = () => {
			target.removeEventListener("pointermove", move);
			target.removeEventListener("pointerup", end);
			target.removeEventListener("pointercancel", end);
			if (hasMoved) onCommit();
		};
		target.addEventListener("pointermove", move);
		target.addEventListener("pointerup", end);
		target.addEventListener("pointercancel", end);
	};
}
