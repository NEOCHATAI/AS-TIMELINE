import type { ExchangeFormat } from "../types";

export type TargetId =
	| "resolve"
	| "premiere"
	| "final-cut"
	| "avid"
	| "other"
	| "subtitles"
	| "chapters"
	| "project";

export interface ExportTarget {
	id: TargetId;
	name: string;
	description: string;
	/** The best one first. None for the project file, which is its own kind. */
	formats: ExchangeFormat[];
	/** What to do in the other app. */
	howTo?: string;
	/** Points at media, so the media can be packed along. */
	usesMedia: boolean;
}

export const FORMAT_NAMES: Record<ExchangeFormat, string> = {
	otio: "OpenTimelineIO (.otio)",
	fcp7xml: "Final Cut Pro 7 XML (.xml)",
	fcpxml: "Final Cut Pro XML (.fcpxml)",
	edl: "Edit decision list (.edl)",
	srt: "SubRip (.srt)",
	vtt: "WebVTT (.vtt)",
	chapters: "Text (.txt)",
};

export const EXPORT_TARGETS: ExportTarget[] = [
	{
		id: "resolve",
		name: "DaVinci Resolve",
		description: "Clips, sound, titles, transitions and markers.",
		formats: ["fcpxml", "fcp7xml", "otio", "edl"],
		howTo: "In Resolve, choose File > Import > Timeline and pick this file.",
		usesMedia: true,
	},
	{
		id: "premiere",
		name: "Premiere Pro",
		description: "Clips, sound, transitions and markers.",
		formats: ["fcp7xml", "otio", "edl"],
		howTo: "In Premiere Pro, choose File > Import and pick this file.",
		usesMedia: true,
	},
	{
		id: "final-cut",
		name: "Final Cut Pro",
		description: "Clips, sound, titles, transitions and markers.",
		formats: ["fcpxml"],
		howTo: "In Final Cut Pro, choose File > Import > XML and pick this file.",
		usesMedia: true,
	},
	{
		id: "avid",
		name: "Avid / EDL",
		description: "One video track with its cuts, dissolves and speeds. Read by almost everything.",
		formats: ["edl"],
		howTo: "Import this file as an EDL (CMX 3600).",
		usesMedia: true,
	},
	{
		id: "other",
		name: "Another editor",
		description: "The open format more and more video apps read.",
		formats: ["otio", "fcpxml", "fcp7xml", "edl"],
		howTo: "Look for OpenTimelineIO or OTIO in the other app's import menu.",
		usesMedia: true,
	},
	{
		id: "subtitles",
		name: "Subtitles",
		description: "Your captions and their times, for YouTube and players.",
		formats: ["srt", "vtt"],
		usesMedia: false,
	},
	{
		id: "chapters",
		name: "YouTube chapters",
		description: "Your markers as a list for the video's description.",
		formats: ["chapters"],
		usesMedia: false,
	},
	{
		id: "project",
		name: "AS: TIMELINE project",
		description: "Everything, media included, in one file. For backups and other computers.",
		formats: [],
		usesMedia: false,
	},
];
