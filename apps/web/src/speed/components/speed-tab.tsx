import { DashboardSpeed02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef } from "react";
import { usePropertyDraft } from "@/components/editor/panels/properties/hooks/use-property-draft";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { NumberField } from "@/components/ui/number-field";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import {
	fitRamp,
	footageLength,
	getSourceSpanAtClipTime,
	reverseFootage,
	SPEED_RAMPS,
	type SpeedPoint,
} from "@/retime";
import { clampRetimeRate, DEFAULT_RETIME_RATE, MAX_RETIME_RATE, MIN_RETIME_RATE } from "@/retime/rate";
import type { AudioElement, RetimeConfig, SlowMotion, VideoElement } from "@/timeline";
import { useElementPreview } from "@/timeline/hooks/use-element-preview";
import { formatNumberForDisplay, getFractionDigitsForStep, snapToStep } from "@/utils/math";
import { RampIcon, SpeedCurve } from "./speed-curve";

const SPEED_STEP = 0.01;
const SPEED_FRACTION_DIGITS = getFractionDigitsForStep({ step: SPEED_STEP });

const SLOW_MOTION: ReadonlyArray<{ value: SlowMotion; label: string; title: string }> = [
	{ value: "off", label: "Off", title: "Repeats the filmed frames" },
	{ value: "blend", label: "Blend", title: "Fades from one filmed frame to the next" },
	{ value: "flow", label: "Smooth", title: "Follows the movement and draws new frames in between" },
];

const rateToDisplay = (rate: number) =>
	formatNumberForDisplay({ value: rate, fractionDigits: SPEED_FRACTION_DIGITS });

function parseSpeed(input: string): number | null {
	const parsed = Number.parseFloat(input);
	if (Number.isNaN(parsed)) return null;
	return clampRetimeRate({ rate: snapToStep({ value: parsed, step: SPEED_STEP }) });
}

/** Nothing to store for a clip that plays as filmed. */
function tidyRetime(retime: RetimeConfig): RetimeConfig | undefined {
	const { rate, maintainPitch, curve, reverse, smooth } = retime;
	const isPlain = rate === DEFAULT_RETIME_RATE && !maintainPitch && !curve && !reverse && (smooth ?? "off") === "off";
	return isPlain ? undefined : retime;
}

export function SpeedTab({ element, trackId }: { element: AudioElement | VideoElement; trackId: string }) {
	const editor = useEditor();
	const { renderElement, previewUpdates } = useElementPreview({ trackId, elementId: element.id, fallback: element });
	const playedAt = useEditor((e) => {
		const local = e.playback.getCurrentTime() - element.startTime;
		return local >= 0 && local <= element.duration ? local : null;
	});
	const retime: RetimeConfig = element.retime ?? { rate: DEFAULT_RETIME_RATE };
	const shown = renderElement.retime ?? retime;
	const rate = clampRetimeRate({ rate: retime.rate });
	const pendingRate = useRef(rate);
	const span = getSourceSpanAtClipTime({ clipTime: element.duration, retime: element.retime });

	const save = (change: Partial<RetimeConfig>) =>
		editor.timeline.updateElementRetime({ trackId, elementId: element.id, retime: tidyRetime({ ...retime, ...change }) });
	const preview = (change: Partial<RetimeConfig>) => previewUpdates({ retime: tidyRetime({ ...retime, ...change }) });
	const withCurve = (curve: SpeedPoint[] | undefined): Partial<RetimeConfig> => ({
		curve,
		// Faster and slower stretches would otherwise go up and down in pitch.
		...(!retime.curve && curve && { maintainPitch: true }),
	});

	const speed = usePropertyDraft({
		displayValue: rateToDisplay(rate),
		parse: parseSpeed,
		onPreview: (next) => {
			pendingRate.current = next;
			preview({ rate: next });
		},
		onCommit: () => save({ rate: pendingRate.current }),
	});

	const reverse = () => {
		const turned = reverseFootage({ ...element, retime: element.retime });
		editor.timeline.updateElements({
			updates: [
				{
					trackId,
					elementId: element.id,
					patch: { ...turned, duration: element.duration, sourceDuration: footageLength(element) } as Partial<VideoElement>,
				},
			],
		});
	};

	return (
		<Section collapsible sectionKey={`${element.id}:speed`}>
			<SectionHeader>
				<SectionTitle>Speed</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Segmented
						label="Kind of speed change"
						value={retime.curve ? "ramp" : "steady"}
						onChange={(kind) =>
							save(
								kind === "ramp"
									? withCurve(fitRamp({ points: [{ at: 0, rate }, { at: 0.5, rate }, { at: 1, rate }], sourceSpan: span }))
									: { curve: undefined, rate: Number(rate.toFixed(SPEED_FRACTION_DIGITS)) },
							)
						}
						items={[
							{ value: "steady", label: "Steady" },
							{ value: "ramp", label: "Ramp" },
						]}
					/>
					{retime.curve && shown.curve ? (
						<>
							<SpeedCurve
								points={shown.curve}
								span={span}
								playedAt={playedAt}
								onPreview={(curve) => preview(withCurve(curve))}
								onCommit={(curve) => save(withCurve(curve))}
							/>
							<div className="grid grid-cols-4 gap-1.5">
								{SPEED_RAMPS.map((ramp) => (
									<button
										key={ramp.id}
										type="button"
										data-testid={`ramp-${ramp.id}`}
										onClick={() => save(withCurve(fitRamp({ points: ramp.points, sourceSpan: span })))}
										className="hover:bg-accent focus-visible:ring-ring flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
									>
										<RampIcon points={ramp.points} />
										<span className="text-muted-foreground w-full truncate text-center text-[10px]">{ramp.name}</span>
									</button>
								))}
							</div>
							<p className="text-muted-foreground text-xs">
								Click the line to add a point, double-click a point to remove it.
							</p>
						</>
					) : (
						<SectionField label="Speed">
							<NumberField
								icon={<HugeiconsIcon icon={DashboardSpeed02Icon} />}
								value={speed.displayValue}
								suffix="x"
								scrubRanges={[
									{ from: MIN_RETIME_RATE, to: 1, pixelsPerUnit: 160 },
									{ from: 1, to: 5, pixelsPerUnit: 48 },
									{ from: 5, to: MAX_RETIME_RATE, pixelsPerUnit: 16 },
								]}
								scrubClamp={{ min: MIN_RETIME_RATE, max: MAX_RETIME_RATE }}
								onFocus={() => {
									pendingRate.current = rate;
									speed.onFocus();
								}}
								onChange={speed.onChange}
								onBlur={speed.onBlur}
								onScrub={speed.scrubTo}
								onScrubEnd={speed.commitScrub}
								onReset={() => save({ rate: DEFAULT_RETIME_RATE })}
								isDefault={rate === DEFAULT_RETIME_RATE}
							/>
						</SectionField>
					)}
					{element.type === "video" && (
						<SectionField label="Slow motion">
							<Segmented
								label="Slow motion"
								value={retime.smooth ?? "off"}
								onChange={(smooth) => save({ smooth })}
								items={SLOW_MOTION}
							/>
						</SectionField>
					)}
					<div className="flex items-center justify-between">
						<span className="text-sm">Play backwards</span>
						<Switch checked={retime.reverse === true} onCheckedChange={reverse} aria-label="Play backwards" />
					</div>
					<div className="flex items-center justify-between">
						<span className="text-sm">Change pitch</span>
						<Switch
							checked={!(retime.maintainPitch ?? false)}
							onCheckedChange={(isChecked) => save({ maintainPitch: !isChecked })}
							aria-label="Change pitch"
						/>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
