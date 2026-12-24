"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import type { AudioTrack, VideoTrack } from "@/timeline";
import { canElementHaveAudio } from "@/timeline/element-utils";
import { cn } from "@/utils/ui";
import { LOUDNESS_TARGETS, normalizeMix, setMasterVolume, setTrackAudio } from "../actions";
import { MASTER_METER } from "../engine/player";
import { countActiveAudioFx } from "../params";
import {
	getMasterVolumeDb,
	getTrackAudio,
	TRACK_VOLUME_MAX,
	TRACK_VOLUME_MIN,
} from "../track-audio";
import { dbToPosition, formatDb, formatPan, positionToDb } from "./fader-scale";
import { LevelMeter, onMeterFrame } from "./level-meter";
import { type ControlScale, Fader, PanControl } from "./mixer-control";
import { formatLufs, runTool } from "./run-tool";

const faderScale: ControlScale = {
	min: TRACK_VOLUME_MIN,
	max: TRACK_VOLUME_MAX,
	defaultValue: 0,
	toPosition: dbToPosition,
	fromPosition: positionToDb,
	format: formatDb,
	step: 0.5,
	bigStep: 3,
};

const panScale: ControlScale = {
	min: -100,
	max: 100,
	defaultValue: 0,
	toPosition: (pan) => (pan + 100) / 200,
	fromPosition: (position) => Math.round(Math.min(1, Math.max(0, position)) * 200 - 100),
	format: formatPan,
	step: 5,
	bigStep: 25,
};

const LOUDNESS_READ_MS = 200;

type SoundTrack = VideoTrack | AudioTrack;

/** Tracks as they lie on the timeline, top to bottom. A new array each time, so compare by item. */
function selectSoundTracks(editor: EditorCore): SoundTrack[] {
	const tracks = editor.timeline.getPreviewTracks();
	if (!tracks) return [];
	return [
		...tracks.overlay.filter((track): track is VideoTrack => track.type === "video"),
		tracks.main,
		...tracks.audio,
	];
}

const selectMasterVolume = (editor: EditorCore) => {
	const tracks = editor.timeline.getPreviewTracks();
	return tracks ? getMasterVolumeDb(tracks) : 0;
};

/** One strip per track with sound, then the master. Fills its container. */
export function MixerPanel({ className }: { className?: string }) {
	const tracks = useEditor(selectSoundTracks);
	const hasSolo = tracks.some((track) => track.solo);
	return (
		<section aria-label="Audio mixer" className={cn("flex h-full min-h-52 min-w-0", className)}>
			<div className="scrollbar-hidden flex min-w-0 flex-1 gap-1 overflow-x-auto p-2">
				{tracks.map((track) => (
					<TrackStrip key={track.id} track={track} isSilenced={hasSolo && !track.solo} />
				))}
			</div>
			<MasterStrip />
		</section>
	);
}

function TrackStrip({ track, isSilenced }: { track: SoundTrack; isSilenced: boolean }) {
	const editor = useEditor();
	const { volumeDb, pan, solo, muted } = getTrackAudio(track);
	const [shownDb, setShownDb] = useState<number | null>(null);
	const [shownPan, setShownPan] = useState<number | null>(null);
	const trackId = track.id;
	const clipsWithFx = track.elements.filter(
		(element) => canElementHaveAudio(element) && countActiveAudioFx(element.params) > 0,
	).length;

	return (
		<div
			role="group"
			aria-label={track.name}
			className="hover:bg-accent/60 flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 rounded-xl px-1.5 py-2 transition-colors"
		>
			<div className="flex w-full items-center justify-between px-0.5 text-[10px]">
				<span className="text-muted-foreground tabular-nums">{formatPan(shownPan ?? pan)}</span>
				<span
					className={cn(
						"rounded-full px-1.5 font-medium",
						clipsWithFx > 0 ? "bg-primary/15 text-primary" : "text-muted-foreground/50",
					)}
					title={
						clipsWithFx > 0
							? `${clipsWithFx} ${clipsWithFx === 1 ? "clip" : "clips"} with audio effects`
							: "No audio effects on this track"
					}
				>
					FX
				</span>
			</div>
			<PanControl
				label={`${track.name} pan`}
				value={pan}
				scale={panScale}
				onPreview={(value) => {
					setShownPan(value);
					editor.audio.previewTrackMix({ trackId, pan: value });
				}}
				onCommit={(value) => {
					setShownPan(null);
					setTrackAudio({ trackId, pan: value });
				}}
			/>
			<div
				className={cn(
					"flex min-h-16 flex-1 gap-1.5 py-1.5 transition-opacity",
					(muted || isSilenced) && "opacity-45",
				)}
			>
				<Fader
					label={`${track.name} volume`}
					value={volumeDb}
					scale={faderScale}
					onPreview={(value) => {
						setShownDb(value);
						editor.audio.previewTrackMix({ trackId, volumeDb: value });
					}}
					onCommit={(value) => {
						setShownDb(null);
						setTrackAudio({ trackId, volumeDb: Math.round(value * 10) / 10 });
					}}
				/>
				<LevelMeter id={trackId} label={`${track.name} level`} />
			</div>
			<span className="text-xs tabular-nums">{formatDb(shownDb ?? volumeDb)}</span>
			<div className="flex gap-1">
				<ToggleKey
					label={`Mute ${track.name}`}
					isOn={muted}
					onClass="bg-destructive/15 text-destructive"
					onClick={() => setTrackAudio({ trackId, muted: !muted })}
				>
					M
				</ToggleKey>
				<ToggleKey
					label={`Solo ${track.name}`}
					isOn={solo}
					onClass="bg-caution/20 text-caution"
					onClick={() => setTrackAudio({ trackId, solo: !solo })}
				>
					S
				</ToggleKey>
			</div>
			<span className="text-muted-foreground w-full truncate text-center text-xs" title={track.name}>
				{track.name}
			</span>
		</div>
	);
}

function ToggleKey({
	label,
	isOn,
	onClass,
	onClick,
	children,
}: {
	label: string;
	isOn: boolean;
	onClass: string;
	onClick: () => void;
	children: string;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			aria-pressed={isOn}
			title={label}
			onClick={onClick}
			className={cn(
				"focus-visible:ring-ring size-6 cursor-pointer rounded-md text-xs font-semibold outline-hidden focus-visible:ring-2",
				isOn ? onClass : "bg-accent text-muted-foreground hover:text-foreground",
			)}
		>
			{children}
		</button>
	);
}

function MasterStrip() {
	const editor = useEditor();
	const volumeDb = useEditor(selectMasterVolume);
	const [shownDb, setShownDb] = useState<number | null>(null);
	return (
		<div
			role="group"
			aria-label="Master"
			className="border-border flex w-44 shrink-0 gap-2 border-l p-2 pl-3"
		>
			<div className="flex flex-col items-center gap-1.5 py-2">
				<div className="flex min-h-16 flex-1 gap-1.5 py-1.5">
					<Fader
						label="Master volume"
						value={volumeDb}
						scale={faderScale}
						onPreview={(value) => {
							setShownDb(value);
							editor.audio.previewMasterVolume({ volumeDb: value });
						}}
						onCommit={(value) => {
							setShownDb(null);
							setMasterVolume({ volumeDb: Math.round(value * 10) / 10 });
						}}
					/>
					<LevelMeter id={MASTER_METER} label="Master level" />
				</div>
				<span className="text-xs tabular-nums">{formatDb(shownDb ?? volumeDb)}</span>
				<span className="text-xs font-medium">Master</span>
			</div>
			<LoudnessReadout />
		</div>
	);
}

const readouts = [
	{ key: "momentary", label: "Now", title: "Momentary loudness, last 0.4 s" },
	{ key: "shortTerm", label: "3 s", title: "Short-term loudness, last 3 s" },
	{ key: "integrated", label: "Overall", title: "Integrated loudness since playback started" },
] as const;

function LoudnessReadout() {
	const editor = useEditor();
	const root = useRef<HTMLDListElement>(null);
	const [isMeasuring, setIsMeasuring] = useState(false);

	useEffect(() => {
		const cells = [...(root.current?.querySelectorAll<HTMLElement>("dd") ?? [])];
		let release: (() => void) | null = null;
		let lastRead = 0;
		const stop = onMeterFrame((now) => {
			if (now - lastRead < LOUDNESS_READ_MS || !editor.playback.getIsPlaying()) return;
			lastRead = now;
			release ??= editor.audio.watchLoudness();
			const reading = editor.audio.readLoudness();
			readouts.forEach(({ key }, index) => {
				const value = reading[key];
				if (cells[index]) cells[index].textContent = value === null || value <= -70 ? "–" : value.toFixed(1);
			});
		});
		return () => {
			stop();
			release?.();
		};
	}, [editor]);

	const matchTo = async (targetLufs: number) => {
		setIsMeasuring(true);
		await runTool({
			working: "Measuring the whole mix…",
			run: async () => {
				const { before, after, isLimitedByRange } = await normalizeMix({ targetLufs });
				const change = `${formatLufs(before)} → ${formatLufs(after)}`;
				return isLimitedByRange
					? `${change}. The mix is too quiet to reach ${targetLufs} with the master alone; raise the clips.`
					: change;
			},
		});
		setIsMeasuring(false);
	};

	return (
		<div className="flex min-w-0 flex-1 flex-col justify-between py-2">
			<dl ref={root} className="flex flex-col gap-1">
				<div className="text-muted-foreground text-[10px]">Loudness (LUFS)</div>
				{readouts.map(({ key, label, title }) => (
					<div key={key} title={title} className="flex items-baseline justify-between gap-1 text-xs">
						<dt className="text-muted-foreground">{label}</dt>
						<dd className="font-medium tabular-nums">–</dd>
					</div>
				))}
			</dl>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="secondary" size="sm" className="w-full px-2 text-xs" disabled={isMeasuring}>
						{isMeasuring ? "Measuring…" : "Match to…"}
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{LOUDNESS_TARGETS.map(({ lufs, label }) => (
						<DropdownMenuItem key={lufs} onClick={() => void matchTo(lufs)}>
							<span className="w-14 tabular-nums">{lufs} LUFS</span>
							<span className="text-muted-foreground">{label}</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
