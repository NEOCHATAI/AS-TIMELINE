import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { type ExpressionTarget, tryExpression } from "@/expressions/apply";
import { buildExpressionPresets } from "@/expressions/presets";
import type { NumberParamDefinition } from "@/params";
import { formatNumberForDisplay, getFractionDigitsForStep } from "@/utils/math";
import type { MediaTime } from "@/wasm";

/** Where a formula is typed, with what it gives right now and a few to start from. */
export function ExpressionForm({
	param,
	target,
	draft,
	isSet,
	keyframeCount,
	onChange,
	onApply,
	onRemove,
}: {
	param: NumberParamDefinition;
	target: ExpressionTarget & { localTime: MediaTime };
	draft: string;
	isSet: boolean;
	keyframeCount: number;
	onChange: (text: string) => void;
	onApply: () => void;
	onRemove: () => void;
}) {
	const isEmpty = draft.trim() === "";
	const trial = tryExpression({ ...target, expression: draft });
	const applyOnEnter = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (trial.problem === null) onApply();
	};

	return (
		<div className="flex flex-col gap-2.5">
			<div className="flex h-5 items-center justify-between">
				<span className="text-xs font-medium">{param.label} formula</span>
				{isSet && (
					<Button variant="text" className="text-muted-foreground text-xs" onClick={onRemove}>
						Remove
					</Button>
				)}
			</div>
			<Textarea
				value={draft}
				rows={2}
				spellCheck={false}
				autoComplete="off"
				aria-label={`${param.label} formula`}
				aria-invalid={trial.problem !== null}
				placeholder="wiggle(3, 40)"
				className="min-h-0 px-2.5 py-1.5 font-mono text-xs md:text-xs"
				onChange={(event) => onChange(event.currentTarget.value)}
				onKeyDown={applyOnEnter}
			/>
			{trial.problem === null ? (
				<p className="text-muted-foreground text-xs tabular-nums">
					{isEmpty
						? "value is the setting itself, time is in seconds."
						: `now: ${formatNumberForDisplay({
								value: trial.result,
								maxFractionDigits: Math.max(1, getFractionDigitsForStep({ step: param.step })),
							})}`}
				</p>
			) : (
				<p className="text-destructive text-xs" role="alert">
					{trial.problem}
				</p>
			)}
			<div className="flex flex-wrap gap-1">
				{buildExpressionPresets({ setting: param }).map((preset) => {
					const isDisabled = Boolean(preset.needsKeyframes) && keyframeCount < 2;
					return (
						<Button
							key={preset.id}
							variant="outline"
							disabled={isDisabled}
							title={isDisabled ? "Add two keyframes first" : preset.hint}
							className="h-6 px-2.5 text-xs font-normal"
							onClick={() => onChange(preset.expression)}
						>
							{preset.label}
						</Button>
					);
				})}
			</div>
		</div>
	);
}
