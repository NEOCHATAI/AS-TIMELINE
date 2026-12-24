// The open scene's sound, for tools that measure it or hand it to an agent.

import type { AudioSignal } from "@/audio-analysis/types";
import { EditorCore } from "@/core";
import type { SceneTracks, TimelineTrack } from "@/timeline";
import { canTrackHaveAudio } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { buildMixPlan, type MixPlan } from "./plan";
import { renderPlan } from "./render";

export function scenePlan(): MixPlan {
	const editor = EditorCore.getInstance();
	return buildMixPlan({
		tracks: editor.scenes.getActiveScene().tracks,
		mediaAssets: editor.media.getAssets(),
	});
}

export function sceneSeconds(): number {
	return EditorCore.getInstance().timeline.getTotalDuration() / TICKS_PER_SECOND;
}

const unmute = <TTrack extends TimelineTrack>(track: TTrack): TTrack =>
	canTrackHaveAudio(track) ? { ...track, muted: false, solo: false } : track;

/** Some clips on their own, before the mixer: no faders, pans, mutes or solos. */
export function clipsPlan(elementIds: ReadonlySet<string>): MixPlan {
	const editor = EditorCore.getInstance();
	const { overlay, main, audio } = editor.scenes.getActiveScene().tracks;
	const tracks: SceneTracks = {
		overlay: overlay.map(unmute),
		main: unmute(main),
		audio: audio.map(unmute),
	};
	const plan = buildMixPlan({ tracks, mediaAssets: editor.media.getAssets() });
	return {
		clips: plan.clips.filter((clip) => elementIds.has(clip.id)),
		tracks: plan.tracks.map(({ id }) => ({ id, volumeDb: 0, pan: 0 })),
		masterVolumeDb: 0,
	};
}

export async function renderSignal({
	plan,
	start,
	end,
	sampleRate,
	channels,
	onProgress,
}: {
	plan: MixPlan;
	/** Seconds. */
	start: number;
	end: number;
	sampleRate: number;
	channels: 1 | 2;
	onProgress?: (progress: number) => void;
}): Promise<AudioSignal> {
	const buffer = await renderPlan({ plan, start, end, sampleRate, onProgress });
	const left = buffer.getChannelData(0);
	const right = buffer.getChannelData(1);
	if (channels === 2) return { channels: [left, right], sampleRate };
	return { channels: [left.map((sample, i) => (sample + right[i]) / 2)], sampleRate };
}
