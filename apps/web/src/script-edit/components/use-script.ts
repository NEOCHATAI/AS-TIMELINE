import { useDeferredValue, useMemo } from "react";
import { useEditor } from "@/editor/use-editor";
import { ticksPerFrameOf } from "../actions";
import { hasUnheard, scriptWords } from "../timeline-words";
import { transcriptsOf } from "../transcripts";
import type { MediaTranscript, ScriptWord } from "../types";

export interface Script {
	words: ScriptWord[];
	/** Something with sound has no text yet. */
	isUnheard: boolean;
	/** Anything was listened to at all. */
	isStarted: boolean;
	languageOf: (word: ScriptWord) => MediaTranscript["language"];
}

/** The script of the open timeline, always true to its clips. */
export function useScript(): Script {
	// A long script may come a moment after the clips themselves have moved.
	const tracks = useDeferredValue(useEditor((e) => e.scenes.getActiveScene().tracks));
	const mediaAssets = useEditor((e) => e.media.getAssets());
	const transcripts = useEditor((e) => transcriptsOf(e.project.getActive()));
	const ticksPerFrame = useEditor((e) => ticksPerFrameOf({ editor: e }));
	return useMemo(() => {
		const words = scriptWords({ tracks, mediaAssets, transcripts, ticksPerFrame });
		return {
			words,
			isUnheard: hasUnheard({ tracks, mediaAssets, transcripts }),
			isStarted: mediaAssets.some(({ id }) => transcripts[id] !== undefined),
			languageOf: ({ mediaId }: ScriptWord) => transcripts[mediaId]?.language ?? "auto",
		};
	}, [tracks, mediaAssets, transcripts, ticksPerFrame]);
}
