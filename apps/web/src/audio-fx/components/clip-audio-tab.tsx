"use client";

import { useState } from "react";
import { ElementParamsTab } from "@/components/editor/panels/properties/components/element-params-tab";
import { Section, SectionContent, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AudioElement, VideoElement } from "@/timeline";
import { cn } from "@/utils/ui";
import {
	addBeatMarkers,
	applyVoicePreset,
	autoDuck,
	LOUDNESS_TARGETS,
	normalizeClips,
	removeAutoDuck,
	removeSilences,
} from "../actions";
import { isDuckKey } from "../ducking";
import { audioFxSections } from "../params";
import { matchVoicePreset, voicePresets } from "../voice-presets";
import { formatLufs, runTool } from "./run-tool";

const LEVEL_KEYS = ["volume", "muted"];

/** Everything about the sound of one clip: level, one-click tools, voices, then the details. */
export function ClipAudioTab({
	element,
	trackId,
}: {
	element: AudioElement | VideoElement;
	trackId: string;
}) {
	return (
		<div className="flex flex-col">
			<ElementParamsTab
				element={element}
				trackId={trackId}
				paramKeys={LEVEL_KEYS}
				sectionKey="audio"
			/>
			<QuickTools element={element} />
			<VoicePicker element={element} />
			{audioFxSections.map((section) => (
				<Section
					key={section.id}
					collapsible
					defaultOpen={section.id === "fades"}
					sectionKey={`${element.id}:audio-${section.id}-group`}
					showTopBorder
					showBottomBorder={false}
				>
					<SectionHeader>
						<SectionTitle>{section.label}</SectionTitle>
					</SectionHeader>
					<SectionContent className="p-0">
						<ElementParamsTab
							element={element}
							trackId={trackId}
							paramKeys={section.params.map((param) => param.key)}
							sectionKey={`audio-${section.id}`}
						/>
					</SectionContent>
				</Section>
			))}
		</div>
	);
}

function hasDucking({ animations }: AudioElement | VideoElement): boolean {
	const volume = animations?.volume;
	return Boolean(volume && "keys" in volume && Array.isArray(volume.keys) && volume.keys.some(isDuckKey));
}

function QuickTools({ element }: { element: AudioElement | VideoElement }) {
	const [isBusy, setIsBusy] = useState(false);
	const elementIds = [element.id];
	const isDucked = hasDucking(element);
	const start = async (...args: Parameters<typeof runTool>) => {
		setIsBusy(true);
		await runTool(...args);
		setIsBusy(false);
	};
	const tool = "h-7 justify-center px-2 text-xs";

	return (
		<div className="grid grid-cols-2 gap-1.5 px-3.5 pb-3">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="outline" size="sm" className={tool} disabled={isBusy}>
						Match loudness
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start">
					{LOUDNESS_TARGETS.map(({ lufs, label }) => (
						<DropdownMenuItem
							key={lufs}
							onClick={() =>
								void start({
									working: "Measuring…",
									run: async () => {
										const [result] = await normalizeClips({ elementIds, targetLufs: lufs });
										return `${formatLufs(result.before)} → ${formatLufs(result.after)}`;
									},
								})
							}
						>
							<span className="w-14 tabular-nums">{lufs} LUFS</span>
							<span className="text-muted-foreground">{label}</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
			<Button
				variant="outline"
				size="sm"
				className={tool}
				disabled={isBusy}
				title="Cuts the pauses out and closes the gaps"
				onClick={() =>
					void start({
						working: "Listening for pauses…",
						run: async (onProgress) => {
							const { cuts, removedSeconds } = await removeSilences({ elementIds, onProgress });
							return cuts === 0
								? "No pauses longer than half a second."
								: `Removed ${cuts} ${cuts === 1 ? "pause" : "pauses"}, ${removedSeconds.toFixed(1)} s.`;
						},
					})
				}
			>
				Remove silences
			</Button>
			<Button
				variant="outline"
				size="sm"
				className={tool}
				disabled={isBusy}
				title="Lowers this clip while someone talks on other tracks"
				onClick={() =>
					isDucked
						? removeAutoDuck({ elementIds })
						: void start({
								working: "Listening for speech…",
								run: async () => {
									const { speechRanges } = await autoDuck({ musicIds: elementIds });
									return `Lowered under ${speechRanges} ${speechRanges === 1 ? "stretch" : "stretches"} of speech.`;
								},
							})
				}
			>
				{isDucked ? "Undo ducking" : "Duck under speech"}
			</Button>
			<Button
				variant="outline"
				size="sm"
				className={tool}
				disabled={isBusy}
				title="Adds a marker on each beat, so clips snap to the music"
				onClick={() =>
					void start({
						working: "Finding the beat…",
						run: async () => {
							const { bpm, markers } = await addBeatMarkers({ elementIds });
							return `${bpm?.toFixed(0) ?? "?"} BPM, ${markers} markers added.`;
						},
					})
				}
			>
				Mark beats
			</Button>
		</div>
	);
}

function VoicePicker({ element }: { element: AudioElement | VideoElement }) {
	const active = matchVoicePreset(element.params);
	return (
		<Section
			collapsible
			sectionKey={`${element.id}:audio-voice`}
			showTopBorder
			showBottomBorder={false}
		>
			<SectionHeader>
				<SectionTitle>Voice</SectionTitle>
			</SectionHeader>
			<SectionContent className="px-3.5 pb-3">
				<div role="group" aria-label="Voice presets" className="grid grid-cols-3 gap-1.5">
					{voicePresets.map(({ id, label, description }) => {
						const isActive = active?.id === id;
						return (
							<button
								key={id}
								type="button"
								aria-pressed={isActive}
								title={description}
								onClick={() => applyVoicePreset({ elementIds: [element.id], presetId: id })}
								className={cn(
									"focus-visible:ring-ring h-8 cursor-pointer truncate rounded-lg px-1.5 text-xs outline-hidden focus-visible:ring-2",
									isActive
										? "bg-primary/15 text-primary font-medium"
										: "bg-accent hover:bg-muted text-foreground",
								)}
							>
								{label}
							</button>
						);
					})}
				</div>
			</SectionContent>
		</Section>
	);
}
