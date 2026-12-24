import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { transcriptsOf } from "./transcripts";
import type { MediaTranscript } from "./types";

/** Keeps a transcript with the project. Listening again later adds to it, so it is no undo step. */
export function saveTranscript({ editor, mediaId, transcript }: { editor: EditorCore; mediaId: string; transcript: MediaTranscript }): void {
	const project = editor.project.getActive();
	editor.project.setActiveProject({ project: { ...project, transcripts: { ...transcriptsOf(project), [mediaId]: transcript } } });
	editor.save.markDirty();
}

/** Spells one word another way. The recording and the clips stay as they are. */
export class SpellWordCommand extends Command {
	private readonly mediaId: string;
	private readonly at: number;
	private readonly text: string;
	private before: string | null = null;

	constructor({ mediaId, at, text }: { mediaId: string; at: number; text: string }) {
		super();
		this.mediaId = mediaId;
		this.at = at;
		this.text = text;
	}

	execute(): CommandResult | undefined {
		this.before = spell({ mediaId: this.mediaId, at: this.at, text: this.text });
		return undefined;
	}

	undo(): void {
		if (this.before !== null) spell({ mediaId: this.mediaId, at: this.at, text: this.before });
	}
}

/** Returns how it was spelled. By time, because words can have been added before it since. */
function spell({ mediaId, at, text }: { mediaId: string; at: number; text: string }): string | null {
	const editor = EditorCore.getInstance();
	const transcript = transcriptsOf(editor.project.getActiveOrNull())[mediaId];
	const word = transcript?.words.find(({ start }) => start === at);
	if (!word) return null;
	saveTranscript({ editor, mediaId, transcript: { ...transcript, words: transcript.words.map((other) => (other === word ? { ...word, text } : other)) } });
	return word.text;
}
