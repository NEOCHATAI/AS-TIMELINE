"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Section, SectionContent, SectionField, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import { maskTarget } from "@/masks/actions";
import { isVisualElement } from "@/timeline/element-utils";
import type { ClipStabilizer, VideoElement, VisualElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { attachToTarget, centreTarget, hideTarget, needsNewLook, stopSteadying } from "../actions";
import { type FollowedTarget, useFollowStore } from "../follow-store";
import { startSteadying, stopWork } from "../run";

const DEFAULTS: Pick<ClipStabilizer, "mode" | "smoothness" | "maxZoom"> = { mode: "smooth", smoothness: 50, maxZoom: 25 };

export function TrackTab({ element, trackId }: { element: VideoElement; trackId: string }) {
	return (
		<div className="flex flex-col">
			<SteadySection element={element} trackId={trackId} />
			<FollowSection element={element} trackId={trackId} />
		</div>
	);
}

function Progress({ label, share }: { label: string; share: number }) {
	return (
		<div className="flex flex-col gap-2" role="status">
			<div className="flex items-center justify-between text-xs">
				<span className="text-muted-foreground">{label}</span>
				<span className="tabular-nums">{Math.round(share * 100)}%</span>
			</div>
			<div className="bg-foreground/10 h-1.5 overflow-hidden rounded-full">
				<div className="bg-primary h-full rounded-full transition-[width]" style={{ width: `${share * 100}%` }} />
			</div>
			<Button variant="secondary" size="sm" onClick={stopWork}>
				Stop
			</Button>
		</div>
	);
}

function SteadySection({ element, trackId }: { element: VideoElement; trackId: string }) {
	const editor = useEditor();
	const work = useFollowStore(({ work }) => (work?.clipId === element.id && work.kind === "steady" ? work : null));
	const { stabilizer } = element;
	const settings = stabilizer ?? DEFAULTS;
	const steady = (change: Partial<typeof DEFAULTS>) => {
		const { mode, smoothness, maxZoom } = { ...settings, ...change };
		void startSteadying({ editor, trackId, clip: element, mode, smoothness, maxZoom });
	};

	return (
		<Section collapsible sectionKey={`${element.id}:steady`}>
			<SectionHeader>
				<SectionTitle>Steady the shot</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Segmented
						label="Steady the shot"
						value={stabilizer?.mode ?? "off"}
						onChange={(mode) => (mode === "off" ? stopSteadying({ editor, trackId, clip: element }) : steady({ mode }))}
						items={[
							{ value: "off", label: "Off" },
							{ value: "smooth", label: "Smooth", title: "Keeps the camera's movement, without the shake" },
							{ value: "lock", label: "Locked", title: "Holds the picture still, as on a tripod" },
						]}
					/>
					{work ? (
						<Progress label="Looking at the camera's movement" share={work.share} />
					) : (
						stabilizer && (
							<>
								{stabilizer.mode === "smooth" && (
									<Setting label="Smoothness" value={stabilizer.smoothness} onChange={(smoothness) => steady({ smoothness })} />
								)}
								<Setting label="Most zoom" value={stabilizer.maxZoom} max={60} suffix="%" onChange={(maxZoom) => steady({ maxZoom })} />
								<p className="text-muted-foreground text-xs">
									Zoomed in {Math.round((stabilizer.solved.zoom - 1) * 100)}% to hide the edges.
									{stabilizer.solved.isLimited && " Some shake is left; taking it out needs more zoom."}
								</p>
								{needsNewLook(element) && (
									<Button variant="secondary" size="sm" onClick={() => steady({})}>
										Steady the new part too
									</Button>
								)}
							</>
						)
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}

/** A slider that only acts when it is let go, as acting takes a moment. */
function Setting({
	label,
	value,
	max = 100,
	suffix = "",
	onChange,
}: {
	label: string;
	value: number;
	max?: number;
	suffix?: string;
	onChange: (value: number) => void;
}) {
	const [dragged, setDragged] = useState<number | null>(null);
	const shown = dragged ?? value;
	return (
		<SectionField label={label}>
			<div className="flex items-center gap-3">
				<Slider
					aria-label={label}
					value={[shown]}
					max={max}
					onValueChange={([next]) => setDragged(next)}
					onValueCommit={([next]) => {
						setDragged(null);
						onChange(next);
					}}
				/>
				<span className="text-muted-foreground w-9 text-right text-xs tabular-nums">
					{shown}
					{suffix}
				</span>
			</div>
		</SectionField>
	);
}

function FollowSection({ element, trackId }: { element: VideoElement; trackId: string }) {
	const work = useFollowStore(({ work }) => (work?.clipId === element.id && work.kind === "follow" ? work : null));
	const isDrawing = useFollowStore(({ drawingOn }) => drawingOn === element.id);
	const setDrawingOn = useFollowStore(({ setDrawingOn }) => setDrawingOn);
	const target = useFollowStore(({ targets }) => targets[element.id]);
	const isReady = target?.mediaId === element.mediaId;

	return (
		<Section collapsible sectionKey={`${element.id}:follow`} showTopBorder>
			<SectionHeader>
				<SectionTitle>Follow something</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					{work ? (
						<Progress label="Following it" share={work.share} />
					) : (
						<Button
							variant={isReady && !isDrawing ? "secondary" : "default"}
							size="sm"
							onClick={() => setDrawingOn(isDrawing ? null : element.id)}
						>
							{isDrawing ? "Cancel" : isReady ? "Follow something else" : "Pick what to follow"}
						</Button>
					)}
					{isDrawing && <p className="text-muted-foreground text-xs">Drag a box around it in the preview, a face or a logo for example.</p>}
					{isReady && !work && !isDrawing && <TargetActions element={element} trackId={trackId} target={target} />}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}

function TargetActions({ element, trackId, target }: { element: VideoElement; trackId: string; target: FollowedTarget }) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const [withSize, setWithSize] = useState(true);
	const [withTurn, setWithTurn] = useState(true);
	const end = element.startTime + element.duration;
	const riders = [...tracks.overlay, tracks.main].flatMap((track) =>
		track.elements
			.filter((other): other is VisualElement => isVisualElement(other))
			.filter((other) => other.id !== element.id && other.startTime < end && other.startTime + other.duration > element.startTime)
			.map((other) => ({ trackId: track.id, element: other })),
	);
	const act = (action: () => void, done: string) => {
		try {
			action();
			toast.success(done);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That didn't work.");
		}
	};
	const lost = target.track.lostAt ?? [];

	return (
		<>
			{lost.length > 0 && (
				<p className="text-muted-foreground text-xs">
					Lost sight of it at {lost.slice(0, 3).map((time) => `${time.toFixed(1)} s`).join(", ")} of the file.
				</p>
			)}
			<SectionField label="Make a clip move with it">
				<div className="flex flex-col gap-2.5">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="secondary" size="sm" disabled={riders.length === 0}>
								{riders.length === 0 ? "Add a title or picture above first" : "Choose a clip"}
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
							{riders.map((rider) => (
								<DropdownMenuItem
									key={rider.element.id}
									onClick={() =>
										act(
											() => attachToTarget({ editor, trackId, clip: element, target, rider, time: editor.playback.getCurrentTime(), withSize, withTurn }),
											`"${rider.element.name}" now moves with it`,
										)
									}
								>
									<span className="max-w-44 truncate">{rider.element.name}</span>
									<span className="text-muted-foreground ml-auto pl-4 text-xs tabular-nums">
										{(rider.element.startTime / TICKS_PER_SECOND).toFixed(1)} s
									</span>
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
					<ToggleRow label="Grow and shrink with it" isOn={withSize} onChange={setWithSize} />
					<ToggleRow label="Turn with it" isOn={withTurn} onChange={setWithTurn} />
				</div>
			</SectionField>
			<SectionField label="Hide it">
				<div className="grid grid-cols-3 gap-1.5">
					{(["blur", "pixels", "black"] as const).map((look) => (
						<Button
							key={look}
							variant="secondary"
							size="sm"
							onClick={() => act(() => hideTarget({ editor, trackId, clip: element, target, look }), "It's hidden. Adjust it under Effects")}
						>
							{{ blur: "Blur", pixels: "Pixels", black: "Black" }[look]}
						</Button>
					))}
				</div>
			</SectionField>
			<SectionField label="Put a mask on it">
				<div className="grid grid-cols-2 gap-1.5">
					<Button
						variant="secondary"
						size="sm"
						onClick={() => act(() => maskTarget({ editor, clipId: element.id, purpose: "cut" }), "It's cut out. Adjust the shape under Masks")}
					>
						Cut it out
					</Button>
					<Button
						variant="secondary"
						size="sm"
						onClick={() => act(() => maskTarget({ editor, clipId: element.id, purpose: "effects" }), "This clip's effects now show only on it")}
					>
						Limit effects to it
					</Button>
				</div>
			</SectionField>
			<SectionField label="Reframe">
				<Button
					variant="secondary"
					size="sm"
					onClick={() => act(() => centreTarget({ editor, trackId, clip: element, target }), "The picture now follows it")}
				>
					Keep it in the middle
				</Button>
			</SectionField>
		</>
	);
}

function ToggleRow({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
	return (
		<div className="flex items-center justify-between">
			<span className="text-sm">{label}</span>
			<Switch checked={isOn} onCheckedChange={onChange} aria-label={label} />
		</div>
	);
}
