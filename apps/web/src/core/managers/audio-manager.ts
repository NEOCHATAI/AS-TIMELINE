import type { LoudnessReading } from "@/audio-fx/engine/meter";
import { buildMixPlan, type MixPlan } from "@/audio-fx/engine/plan";
import { type MeterHandle, MixPlayer } from "@/audio-fx/engine/player";
import type { EditorCore } from "@/core";
import { createAudioContext } from "@/media/audio";
import { planAtSpeed } from "@/playback/plan-at-speed";
import { MAX_HEARD_SPEED } from "@/playback/shuttle";
import { TICKS_PER_SECOND } from "@/wasm";

/** Edits arrive many times a second while dragging; the sound follows at this pace. */
const REFRESH_MS = 60;

export class AudioManager {
	private player: MixPlayer | null = null;
	private plan: MixPlan | null = null;
	/** Speed that the player's plan was made for. */
	private planSpeed = 1;
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	/** Speed of the sound that is playing; 0 is silence. */
	private heardSpeed = 0;
	private wasPlaying = false;
	private lastVolume = 1;
	private unsubscribers: Array<() => void> = [];

	constructor(private editor: EditorCore) {
		this.lastVolume = this.editor.playback.getVolume();
		this.unsubscribers.push(
			this.editor.playback.subscribe(this.handlePlaybackChange),
			this.editor.timeline.subscribe(this.handleTimelineChange),
			this.editor.media.subscribe(this.handleTimelineChange),
			this.editor.playback.onSeek(this.handleSeek),
		);
		if ((process.env.NODE_ENV !== "production" || process.env.AS_TIMELINE_TEST === "1") && typeof window !== "undefined") {
			void import("@/audio-fx/test-hook").then((hook) => hook.installAudioTestHook(this.editor));
		}
	}

	dispose(): void {
		if (this.refreshTimer) clearTimeout(this.refreshTimer);
		for (const unsubscribe of this.unsubscribers) unsubscribe();
		this.unsubscribers = [];
		this.player?.dispose();
		this.player = null;
	}

	/** Live level of a track, or of the whole mix with `MASTER_METER`. Dispose it when done. */
	createMeter(id: string): MeterHandle | null {
		return this.ensurePlayer()?.createMeter(id) ?? null;
	}

	/** Starts measuring loudness while playing; call the result to stop. */
	watchLoudness(): () => void {
		return this.ensurePlayer()?.watchLoudness() ?? (() => {});
	}

	readLoudness(): LoudnessReading {
		return (
			this.player?.readLoudness() ?? { momentary: null, shortTerm: null, integrated: null }
		);
	}

	/** Lets a fader or pan be heard while it is dragged, before the change is saved. */
	previewTrackMix({
		trackId,
		volumeDb,
		pan,
	}: {
		trackId: string;
		volumeDb?: number;
		/** -100 to 100. */
		pan?: number;
	}): void {
		const plan = this.currentPlan();
		this.player?.previewMix({
			masterVolumeDb: plan.masterVolumeDb,
			tracks: plan.tracks.map((track) =>
				track.id === trackId
					? {
							...track,
							volumeDb: volumeDb ?? track.volumeDb,
							pan: pan === undefined ? track.pan : pan / 100,
						}
					: track,
			),
		});
	}

	previewMasterVolume({ volumeDb }: { volumeDb: number }): void {
		this.player?.previewMix({ tracks: this.currentPlan().tracks, masterVolumeDb: volumeDb });
	}

	/** Milliseconds from pressing play to the first sound, last time it played. */
	getLastStartMs(): number | null {
		return this.player?.lastStartMs ?? null;
	}

	/** Speed the sound should have now; 0 for silence, as when playing backwards or very fast. */
	private get wantedSpeed(): number {
		const { playback } = this.editor;
		if (!playback.getIsPlaying() || playback.getIsScrubbing()) return 0;
		const speed = playback.getSpeed();
		return speed > 0 && speed <= MAX_HEARD_SPEED ? speed : 0;
	}

	private handlePlaybackChange = (): void => {
		const volume = this.editor.playback.getVolume();
		if (volume !== this.lastVolume) {
			this.lastVolume = volume;
			this.player?.setMonitorVolume(volume);
		}
		const speed = this.wantedSpeed;
		const isPlaying = this.editor.playback.getIsPlaying();
		if (speed === this.heardSpeed && isPlaying === this.wasPlaying) return;
		if (this.heardSpeed > 0) this.player?.stop();
		this.heardSpeed = speed;
		this.wasPlaying = isPlaying;
		if (speed > 0) this.start();
		else this.scheduleRefresh();
	};

	private handleSeek = (): void => {
		if (this.wantedSpeed > 0) this.start();
		else this.scheduleRefresh();
	};

	private handleTimelineChange = (): void => {
		this.plan = null;
		this.scheduleRefresh();
	};

	private playheadSeconds(): number {
		return this.editor.playback.getCurrentTime() / TICKS_PER_SECOND;
	}

	private start(): void {
		const at = performance.now();
		const player = this.ensurePlayer();
		if (!player) return;
		this.applyPlan();
		void player.start({ time: this.playheadSeconds() / this.planSpeed, at });
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer) return;
		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = null;
			if (this.editor.playback.getIsScrubbing()) {
				this.scheduleRefresh();
				return;
			}
			this.applyPlan();
			if (!this.editor.playback.getIsPlaying()) void this.player?.warm(this.playheadSeconds());
		}, REFRESH_MS);
	}

	private currentPlan(): MixPlan {
		const tracks =
			this.editor.timeline.getPreviewTracks() ??
			this.editor.scenes.getActiveSceneOrNull()?.tracks;
		this.plan ??= tracks
			? buildMixPlan({ tracks, mediaAssets: this.editor.media.getAssets() })
			: { clips: [], tracks: [], masterVolumeDb: 0 };
		return this.plan;
	}

	private applyPlan(): void {
		const speed = this.wantedSpeed || 1;
		const isNew = this.plan === null || speed !== this.planSpeed;
		const plan = this.currentPlan();
		if (plan.clips.length > 0) this.ensurePlayer();
		if (!isNew) return;
		this.planSpeed = speed;
		this.player?.setPlan(planAtSpeed({ plan, speed }));
	}

	private ensurePlayer(): MixPlayer | null {
		if (this.player) return this.player;
		if (typeof window === "undefined") return null;
		this.player = new MixPlayer(createAudioContext());
		this.player.setMonitorVolume(this.lastVolume);
		this.player.setPlan(planAtSpeed({ plan: this.currentPlan(), speed: this.planSpeed }));
		return this.player;
	}
}
