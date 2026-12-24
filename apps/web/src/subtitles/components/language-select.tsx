import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TRANSCRIPTION_LANGUAGES } from "@/transcription/supported-languages";
import type { TranscriptionLanguage } from "@/transcription/types";

/** The language people speak in the video. The speech engine can't tell by itself. */
export function LanguageSelect({ value, onChange, disabled }: { value: TranscriptionLanguage; onChange: (language: TranscriptionLanguage) => void; disabled?: boolean }) {
	return (
		<Select
			value={value}
			disabled={disabled}
			onValueChange={(code) => {
				const language = TRANSCRIPTION_LANGUAGES.find((known) => known.code === code);
				if (language) onChange(language.code);
			}}
		>
			<SelectTrigger aria-label="Language">
				<SelectValue placeholder="Select a language" />
			</SelectTrigger>
			<SelectContent>
				{TRANSCRIPTION_LANGUAGES.map(({ code, name }) => (
					<SelectItem key={code} value={code}>
						{name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
