"use client";

import { useEffect, useMemo, useState } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { useEditor } from "@/editor/use-editor";
import { guessLanguage } from "@/transcription/guess-language";
import { NEEDS_APP, textsToRead } from "../actions";
import { speechHost } from "../host";
import { addText, addTitles, currentVoice, listenToText, loadVoices, stopPlaying, stopReading, useSpeech, useSpeechSettings, type Work } from "../store";
import { groupVoices, voiceLabel } from "../voices";

const WORKING: Record<Work, string> = { listen: "Making the sound", add: "Adding the sound", titles: "Reading the texts" };

/** Text in, a voice on the timeline out. */
export function SpeechView() {
	const editor = useEditor();
	const { text, voices, work, isPlaying, error } = useSpeech();
	// Asked after the first drawing, as pages are also drawn where there is no window.
	const [isAvailable, setIsAvailable] = useState(true);
	useEffect(() => {
		const hasHost = speechHost() !== null;
		setIsAvailable(hasHost);
		if (hasHost) void loadVoices();
		return stopPlaying;
	}, []);
	const isReady = isAvailable && voices !== null && voices.length > 0 && work === null;
	const canRead = isReady && text.trim() !== "";

	return (
		<PanelView title="Read aloud">
			<div className="flex flex-col gap-4 pb-4">
				{!isAvailable && <p className="text-muted-foreground text-xs leading-relaxed">{NEEDS_APP}</p>}
				<Textarea
					aria-label="Text to read aloud"
					placeholder="Type or paste what the voice should say"
					className="min-h-32 resize-y"
					value={text}
					disabled={!isAvailable}
					onChange={(event) => useSpeech.setState({ text: event.target.value })}
				/>
				<VoiceSettings isDisabled={!isAvailable || work !== null} />
				<div className="flex gap-2">
					<Button type="button" variant="outline" className="flex-1" disabled={!isPlaying && !canRead} onClick={() => (isPlaying ? stopReading() : void listenToText({ editor }))}>
						{isPlaying ? "Stop" : "Listen"}
					</Button>
					<Button type="button" className="flex-1" disabled={!canRead} onClick={() => void addText({ editor })}>
						Add at playhead
					</Button>
				</div>
				{work && (
					<div className="flex flex-col gap-2" role="status">
						<div className="flex items-center justify-between gap-2 text-xs">
							<span>{WORKING[work.kind]}</span>
							<Button type="button" variant="ghost" size="sm" onClick={stopReading}>
								Stop
							</Button>
						</div>
						<Progress aria-label={WORKING[work.kind]} value={work.share * 100} />
					</div>
				)}
				{error && (
					<p role="alert" className="text-destructive bg-destructive/10 border-destructive/20 rounded-md border p-3 text-xs leading-relaxed">
						{error}
					</p>
				)}
				{voices?.length === 0 && <p className="text-muted-foreground text-xs leading-relaxed">This computer has no voices. Add one in its speech settings, then open this app again.</p>}
				<TitlesSection isReady={isReady} />
			</div>
		</PanelView>
	);
}

function VoiceSettings({ isDisabled }: { isDisabled: boolean }) {
	const voices = useSpeech((speech) => speech.voices);
	const { voiceId, rate } = useSpeechSettings();
	const groups = useMemo(() => groupVoices({ voices: voices ?? [], first: guessLanguage() }), [voices]);
	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-col gap-1.5">
				<span className="text-xs">Voice</span>
				<Select value={currentVoice({ voices, voiceId })?.id ?? ""} disabled={isDisabled || groups.length === 0} onValueChange={(id) => id && useSpeechSettings.setState({ voiceId: id })}>
					<SelectTrigger aria-label="Voice">
						<SelectValue placeholder="No voice yet" />
					</SelectTrigger>
					<SelectContent>
						{groups.map(({ language, voices: own }) => (
							<SelectGroup key={language}>
								<SelectLabel>{language}</SelectLabel>
								{own.map((voice) => (
									<SelectItem key={voice.id} value={voice.id}>
										{voiceLabel(voice)}
									</SelectItem>
								))}
							</SelectGroup>
						))}
					</SelectContent>
				</Select>
			</div>
			<div className="flex flex-col gap-2">
				<div className="flex items-center justify-between text-xs">
					<span>Speed</span>
					<span className="text-muted-foreground tabular-nums">{rate.toFixed(2)}x</span>
				</div>
				<Slider aria-label="Speed" min={0.5} max={2} step={0.05} disabled={isDisabled} value={[rate]} onValueChange={([value]) => useSpeechSettings.setState({ rate: value })} />
			</div>
		</div>
	);
}

function TitlesSection({ isReady }: { isReady: boolean }) {
	const editor = useEditor();
	const tracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const chosen = useEditor((e) => e.selection.getSelectedElements());
	const selected = useMemo(() => textsToRead({ tracks, chosen }).length, [tracks, chosen]);
	const captions = useMemo(() => textsToRead({ tracks }).length, [tracks]);
	const label = selected > 0 ? `Read ${selected === 1 ? "the selected text" : `${selected} selected texts`} aloud` : `Read all ${captions} captions aloud`;
	return (
		<div className="flex flex-col gap-2 border-t pt-4">
			<h3 className="text-xs">Titles and captions</h3>
			<p className="text-muted-foreground text-[0.7rem] leading-relaxed">
				{selected > 0 || captions > 0 ? "Each text gets a clip of its own, at the time it is on screen." : "Select a title or caption on the timeline to have it read at its own time."}
			</p>
			{(selected > 0 || captions > 0) && (
				<Button type="button" variant="outline" disabled={!isReady} onClick={() => void addTitles({ editor })}>
					{captions === 1 && selected === 0 ? "Read the caption aloud" : label}
				</Button>
			)}
		</div>
	);
}
