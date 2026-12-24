import { SectionField } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useEditor } from "@/editor/use-editor";
import { LanguageSelect } from "@/subtitles/components/language-select";
import { spokenLanguage, startListening, stopListening, useListening, useScriptSettings } from "../store";

/** Asks for the language, then writes down what is said. */
export function StartListening({ isAgain, onClose }: { isAgain: boolean; onClose?: () => void }) {
	const editor = useEditor();
	const settings = useScriptSettings();
	return (
		<div className="flex flex-col gap-4 px-3.5 pt-1">
			<p className="text-muted-foreground text-xs leading-relaxed">
				{isAgain
					? "Listens to the whole timeline once more. Words you corrected go back to what is heard."
					: "Turns what is said into text. Delete words in the text and they are cut from the video. It all happens on this computer."}
			</p>
			<SectionField label="Language spoken">
				<LanguageSelect value={spokenLanguage(settings)} onChange={(language) => useScriptSettings.setState({ language })} />
			</SectionField>
			<div className="flex gap-2">
				<Button
					className="flex-1"
					onClick={() => {
						void startListening({ editor, again: isAgain });
						onClose?.();
					}}
				>
					{isAgain ? "Listen again" : "Make the script"}
				</Button>
				{onClose && (
					<Button variant="outline" onClick={onClose}>
						Cancel
					</Button>
				)}
			</div>
			{!isAgain && <p className="text-muted-foreground text-[0.7rem] leading-relaxed">The first time takes longer, as the speech model has to be downloaded once.</p>}
		</div>
	);
}

/** How far it is, what went wrong, and what was left out. */
export function ListeningStatus({ isUnheard }: { isUnheard: boolean }) {
	const editor = useEditor();
	const { progress, error, music } = useListening();
	if (progress) {
		const percent = Math.round(progress.share * 100);
		return (
			<div className="bg-accent mx-3 mb-2 flex flex-col gap-2 rounded-[10px] px-3 py-2 text-xs" role="status">
				<div className="flex items-center justify-between gap-2">
					<span className="truncate">
						{progress.message}
						{percent > 0 && ` ${percent}%`}
					</span>
					<Button variant="ghost" size="sm" className="h-6 text-xs" onClick={stopListening}>
						Stop
					</Button>
				</div>
				<Progress value={percent} className="h-1" aria-label="Listening" />
			</div>
		);
	}
	return (
		<>
			{error && (
				<p role="alert" className="bg-destructive/10 text-destructive mx-3 mb-2 rounded-[10px] px-3 py-2 text-xs">
					{error}
				</p>
			)}
			{isUnheard && (
				<Notice action="Listen" onAction={() => void startListening({ editor })}>
					Some clips have no text yet.
				</Notice>
			)}
			{music.length > 0 && (
				<Notice action="Listen anyway" onAction={() => void startListening({ editor, withMusic: true })}>
					{music.length === 1 ? `${music[0]} sounds like music, so it was left out.` : `${music.length} files sound like music, so they were left out.`}
				</Notice>
			)}
		</>
	);
}

export function Notice({ children, action, onAction }: { children: React.ReactNode; action: string; onAction: () => void }) {
	return (
		<div className="bg-accent mx-3 mb-2 flex items-center justify-between gap-2 rounded-[10px] py-1.5 pr-1.5 pl-3 text-xs">
			<span className="min-w-0">{children}</span>
			<Button variant="ghost" size="sm" className="h-6 shrink-0 text-xs" onClick={onAction}>
				{action}
			</Button>
		</div>
	);
}
