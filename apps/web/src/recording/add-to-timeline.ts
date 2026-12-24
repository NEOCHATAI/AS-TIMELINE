import { AddTrackCommand, BatchCommand, InsertElementCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { nextVoiceName, pickVoiceTrack, type RecordingPlacement, type VoiceTrack } from "./placement";

function voiceTracks({ editor }: { editor: EditorCore }): VoiceTrack[] {
	return editor.scenes.getActiveScene().tracks.audio.map((track) => ({
		id: track.id,
		isMuted: track.muted,
		clips: track.elements.map((element) => ({
			name: element.name,
			start: mediaTimeToSeconds({ time: element.startTime }),
			end: mediaTimeToSeconds({ time: element.startTime }) + mediaTimeToSeconds({ time: element.duration }),
		})),
	}));
}

export function newVoiceName({ editor }: { editor: EditorCore }): string {
	return nextVoiceName({
		names: [
			...editor.media.getAssets().map(({ name }) => name),
			...voiceTracks({ editor }).flatMap(({ clips }) => clips.map(({ name }) => name)),
		],
	});
}

/** Puts a recording into the project's media and onto a free audio track. */
export async function addRecordingToTimeline({
	editor,
	projectId,
	file,
	name,
	placement,
}: {
	editor: EditorCore;
	/** The project it was recorded in. */
	projectId: string;
	file: File;
	name: string;
	placement: RecordingPlacement;
}): Promise<void> {
	if (editor.project.getActiveOrNull()?.metadata.id !== projectId) throw new Error("The project was closed.");
	const { startSeconds, durationSeconds } = placement;
	const asset = await editor.media.addMediaAsset({
		projectId,
		asset: { name: file.name, type: "audio", file, url: URL.createObjectURL(file), duration: durationSeconds, hasAudio: true },
	});
	if (!asset) throw new Error("There was no room to store it.");

	const element = buildElementFromMedia({
		mediaId: asset.id,
		mediaType: "audio",
		name,
		duration: mediaTimeFromSeconds({ seconds: durationSeconds }),
		startTime: mediaTimeFromSeconds({ seconds: startSeconds }),
	});
	const free = pickVoiceTrack({ tracks: voiceTracks({ editor }), start: startSeconds, end: startSeconds + durationSeconds });
	if (free) {
		editor.command.execute({ command: new InsertElementCommand({ element, placement: { mode: "explicit", trackId: free } }), ripple: false });
		return;
	}
	const addTrack = new AddTrackCommand({ type: "audio" });
	editor.command.execute({
		command: new BatchCommand([addTrack, new InsertElementCommand({ element, placement: { mode: "explicit", trackId: addTrack.getTrackId() } })]),
		ripple: false,
	});
}
