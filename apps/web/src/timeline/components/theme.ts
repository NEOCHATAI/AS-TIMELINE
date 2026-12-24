import type { TrackType } from "@/timeline";

export const TIMELINE_AUDIO_WAVEFORM_COLOR = "rgba(255, 255, 255, 0.7)";

export const TIMELINE_TRACK_THEME: Record<
	TrackType,
	{
		elementClassName: string;
		waveformColor?: string;
	}
> = {
	video: { elementClassName: "transparent" },
	text: {
		elementClassName:
			"clip bg-[#c2457f]",
	},
	audio: {
		elementClassName:
			"clip bg-[#1f7f63]",
		waveformColor: TIMELINE_AUDIO_WAVEFORM_COLOR,
	},
	graphic: {
		elementClassName:
			"clip bg-[#bf6a1f]",
	},
	effect: {
		elementClassName:
			"clip bg-[#6a55cf]",
	},
} as const;

export const SELECTED_TRACK_ROW_CLASS = "bg-accent/60";
export const DEFAULT_TIMELINE_BOOKMARK_COLOR = "#ff9f0a";

export function getTimelineElementClassName({
	type,
}: {
	type: TrackType;
}): string {
	return TIMELINE_TRACK_THEME[type].elementClassName.trim();
}
