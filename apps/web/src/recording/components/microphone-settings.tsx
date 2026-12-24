"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { describeMicrophoneError, openMicrophoneSettings } from "../host";
import { DEFAULT_MICROPHONE, listMicrophones, type Microphone, type MicrophoneChoice, openMicrophone } from "../microphone";
import type { MicrophoneProblem } from "../problems";
import { recordingLevel, saveUnsavedRecording } from "../recorder";
import { useRecording, useRecordingSettings } from "../store";
import { LevelBar } from "./level-bar";

/** Which microphone, how loud it is, and how recording behaves. Mounted only while it is open. */
export function MicrophoneSettings() {
	const { deviceId, hasCountdown, mutesTimeline, stopsAtEnd, reducesNoise, change } = useRecordingSettings();
	const unsaved = useRecording((state) => state.unsaved);
	const { choices, problem, read } = useMicrophoneCheck();
	// One that was unplugged stays remembered, but the default is what gets used.
	const selected = choices.some(({ id }) => id === deviceId) ? deviceId : DEFAULT_MICROPHONE;

	return (
		<div className="flex flex-col gap-3">
			<Select value={selected} onValueChange={(id) => change({ deviceId: id })}>
				<SelectTrigger className="w-full" aria-label="Microphone">
					<SelectValue />
				</SelectTrigger>
				<SelectContent className="max-w-80">
					<SelectItem value={DEFAULT_MICROPHONE}>Default microphone</SelectItem>
					{choices.map(({ id, name }) => (
						<SelectItem key={id} value={id}>
							{name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>

			{problem ? (
				<div role="alert" className="flex flex-col items-start gap-2 text-xs">
					<p>
						<span className="font-medium">{problem.title}.</span> <span className="text-muted-foreground">{problem.help}</span>
					</p>
					{problem.isBlockedBySystem && (
						<Button variant="outline" size="sm" onClick={openMicrophoneSettings}>
							Open settings
						</Button>
					)}
				</div>
			) : (
				<LevelBar read={read} />
			)}

			<div className="flex flex-col gap-2.5">
				<Option label="Count down 3-2-1" isOn={hasCountdown} onChange={(isOn) => change({ hasCountdown: isOn })} />
				<Option label="Mute the timeline" isOn={mutesTimeline} onChange={(isOn) => change({ mutesTimeline: isOn })} />
				<Option label="Stop at the end of the video" isOn={stopsAtEnd} onChange={(isOn) => change({ stopsAtEnd: isOn })} />
				<Option label="Reduce background noise" isOn={reducesNoise} onChange={(isOn) => change({ reducesNoise: isOn })} />
			</div>

			{unsaved && (
				<Button variant="outline" size="sm" onClick={saveUnsavedRecording}>
					Save the last recording as a file
				</Button>
			)}
		</div>
	);
}

function Option({ label, isOn, onChange }: { label: ReactNode; isOn: boolean; onChange: (isOn: boolean) => void }) {
	const id = useId();
	return (
		<div className="flex items-center justify-between gap-3">
			<label htmlFor={id} className="cursor-pointer text-xs">
				{label}
			</label>
			<Switch id={id} checked={isOn} onCheckedChange={onChange} />
		</div>
	);
}

/** Listens to the chosen microphone while the settings are open. A running recording has it already. */
function useMicrophoneCheck(): { choices: MicrophoneChoice[]; problem: MicrophoneProblem | null; read: () => number } {
	const deviceId = useRecordingSettings((state) => state.deviceId);
	const reducesNoise = useRecordingSettings((state) => state.reducesNoise);
	const isIdle = useRecording((state) => state.phase === "idle");
	const [choices, setChoices] = useState<MicrophoneChoice[]>([]);
	const [problem, setProblem] = useState<MicrophoneProblem | null>(null);
	const microphone = useRef<Microphone | null>(null);

	useEffect(() => {
		const update = () => void listMicrophones().then(setChoices, () => setChoices([]));
		update();
		navigator.mediaDevices?.addEventListener("devicechange", update);
		return () => navigator.mediaDevices?.removeEventListener("devicechange", update);
	}, []);

	useEffect(() => {
		if (!isIdle) return;
		let isGone = false;
		openMicrophone({ deviceId, removesEcho: false, reducesNoise })
			.then(async (opened) => {
				if (isGone) {
					opened.close();
					return;
				}
				microphone.current = opened;
				setProblem(null);
				// Names are only given out once a microphone may be used.
				setChoices(await listMicrophones());
			})
			.catch(async (error: unknown) => {
				const described = await describeMicrophoneError({ error });
				if (!isGone) setProblem(described);
			});
		return () => {
			isGone = true;
			microphone.current?.close();
			microphone.current = null;
		};
	}, [deviceId, reducesNoise, isIdle]);

	return { choices, problem, read: () => microphone.current?.level() ?? recordingLevel() };
}
