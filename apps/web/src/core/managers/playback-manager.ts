import type { EditorCore } from "@/core";
import { playedTo } from "@/playback/clock";
import type { TimeRange } from "@/range/marks";
import { getMarkedRange } from "@/range/read";
import { clampMediaTime, type MediaTime, ZERO_MEDIA_TIME } from "@/wasm";

export class PlaybackManager {
	private isPlaying = false;
	private currentTime: MediaTime = ZERO_MEDIA_TIME;
	private volume = 1;
	private muted = false;
	private previousVolume = 1;
	private isScrubbing = false;
	private previewTime: MediaTime | null = null;
	private listeners = new Set<() => void>();
	private updateListeners = new Set<(time: MediaTime) => void>();
	private seekListeners = new Set<(time: MediaTime) => void>();
	private playbackTimer: number | null = null;
	private playbackStartWallTime = 0;
	private playbackStartTime: number = ZERO_MEDIA_TIME;
	private speed = 1;
	private isLooping = false;
	private timelineScopeBound = false;

	constructor(private editor: EditorCore) {}

	bindTimelineScope(): void {
		if (this.timelineScopeBound) {
			return;
		}

		const reconcile = () => {
			this.reconcileTimelineScope();
		};
		this.editor.timeline.subscribe(reconcile);
		this.editor.scenes.subscribe(reconcile);
		this.timelineScopeBound = true;
		this.reconcileTimelineScope();
	}

	/** Plays from the playhead. A negative speed plays backwards. */
	play({ speed = 1 }: { speed?: number } = {}): void {
		const maxTime = this.editor.timeline.getTotalDuration();
		if (maxTime <= 0 || speed === 0) {
			return;
		}

		const start = this.findStart({ speed, maxTime });
		if (start !== this.currentTime) {
			this.seek({ time: start });
		}

		this.previewTime = null;
		this.isPlaying = true;
		this.speed = speed;
		this.startTimer();
		this.notify();
	}

	pause(): void {
		this.isPlaying = false;
		this.speed = 1;
		this.stopTimer();
		this.notify();
	}

	toggle(): void {
		if (this.isPlaying) {
			this.pause();
		} else {
			this.play();
		}
	}

	seek({ time }: { time: MediaTime }): void {
		this.previewTime = null;
		this.currentTime = this.clampTimeToTimeline(time);
		if (this.isPlaying) {
			this.playbackStartWallTime = performance.now();
			this.playbackStartTime = this.currentTime;
		}
		this.notify();
		this.notifySeek(this.currentTime);
	}

	/**
	 * A frame to show without moving the playhead, for the mouse passing over the
	 * timeline. Not announced: the preview reads it on every animation frame.
	 */
	setPreviewTime({ time }: { time: MediaTime | null }): void {
		this.previewTime = time;
	}

	/** What the preview draws: the hovered frame while paused, else the playhead. */
	getRenderTime(): MediaTime {
		if (this.isPlaying) return this.currentTime;
		return this.previewTime ?? this.currentTime;
	}

	setVolume({ volume }: { volume: number }): void {
		const clampedVolume = Math.max(0, Math.min(1, volume));
		this.volume = clampedVolume;
		this.muted = clampedVolume === 0;
		if (clampedVolume > 0) {
			this.previousVolume = clampedVolume;
		}
		this.notify();
	}

	mute(): void {
		if (this.volume > 0) {
			this.previousVolume = this.volume;
		}
		this.muted = true;
		this.volume = 0;
		this.notify();
	}

	unmute(): void {
		this.muted = false;
		this.volume = this.previousVolume;
		this.notify();
	}

	toggleMute(): void {
		if (this.muted) {
			this.unmute();
		} else {
			this.mute();
		}
	}

	getIsPlaying(): boolean {
		return this.isPlaying;
	}

	/** How fast it plays: 1 is normal, negative is backwards. */
	getSpeed(): number {
		return this.speed;
	}

	getIsLooping(): boolean {
		return this.isLooping;
	}

	/** Repeats the marked part, or the whole timeline when nothing is marked. */
	setLooping({ isLooping }: { isLooping: boolean }): void {
		if (isLooping === this.isLooping) return;
		this.isLooping = isLooping;
		this.notify();
	}

	getCurrentTime(): MediaTime {
		return this.currentTime;
	}

	getVolume(): number {
		return this.volume;
	}

	isMuted(): boolean {
		return this.muted;
	}

	setScrubbing({ isScrubbing }: { isScrubbing: boolean }): void {
		this.isScrubbing = isScrubbing;
		this.notify();
	}

	getIsScrubbing(): boolean {
		return this.isScrubbing;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	onUpdate(listener: (time: MediaTime) => void): () => void {
		this.updateListeners.add(listener);
		return () => this.updateListeners.delete(listener);
	}

	onSeek(listener: (time: MediaTime) => void): () => void {
		this.seekListeners.add(listener);
		return () => this.seekListeners.delete(listener);
	}

	private reconcileTimelineScope(): void {
		const maxTime = this.editor.timeline.getTotalDuration();
		const nextTime = this.clampTimeToTimeline(this.currentTime);
		const isAtEnd = nextTime >= maxTime && this.speed > 0 && !this.isLooping;
		const shouldPause = this.isPlaying && (isAtEnd || maxTime <= 0);
		const timeChanged = nextTime !== this.currentTime;

		if (!timeChanged && !shouldPause) {
			return;
		}

		if (shouldPause) {
			this.isPlaying = false;
			this.speed = 1;
			this.stopTimer();
		}

		this.currentTime = nextTime;
		if (this.isPlaying) {
			this.playbackStartTime = nextTime;
			this.playbackStartWallTime = performance.now();
		}
		this.notify();

		if (timeChanged) {
			this.notifySeek(this.currentTime);
			this.dispatchSeekEvent(this.currentTime);
		}
	}

	private notify(): void {
		this.listeners.forEach((fn) => {
			fn();
		});
	}

	private notifyUpdate(time: MediaTime): void {
		this.updateListeners.forEach((fn) => {
			fn(time);
		});
	}

	private notifySeek(time: MediaTime): void {
		this.seekListeners.forEach((fn) => {
			fn(time);
		});
	}

	private startTimer(): void {
		if (this.playbackTimer) {
			cancelAnimationFrame(this.playbackTimer);
		}

		this.playbackStartWallTime = performance.now();
		this.playbackStartTime = this.currentTime;
		this.updateTime();
	}

	private stopTimer(): void {
		if (this.playbackTimer) {
			cancelAnimationFrame(this.playbackTimer);
			this.playbackTimer = null;
		}
	}

	private updateTime = (): void => {
		if (!this.isPlaying) return;

		const { time, restartsAt, hasEnded } = playedTo({
			from: this.playbackStartTime,
			elapsed: (performance.now() - this.playbackStartWallTime) / 1000,
			speed: this.speed,
			duration: this.editor.timeline.getTotalDuration(),
			loop: this.getLoop(),
			fps: this.editor.project.getActive().settings.fps,
		});

		if (hasEnded) {
			this.pause();
			this.currentTime = time;
			this.notify();
			this.notifySeek(time);
			this.dispatchSeekEvent(time);
			return;
		}

		this.currentTime = time;
		if (restartsAt !== undefined) {
			this.playbackStartTime = restartsAt;
			this.playbackStartWallTime = performance.now();
			// The sound has to jump too.
			this.notifySeek(time);
		}
		this.notifyUpdate(time);
		this.dispatchUpdateEvent(time);
		this.playbackTimer = requestAnimationFrame(this.updateTime);
	};

	private getLoop(): TimeRange | null {
		if (!this.isLooping) return null;
		return (
			getMarkedRange({ editor: this.editor }) ?? {
				start: ZERO_MEDIA_TIME,
				end: this.editor.timeline.getTotalDuration(),
			}
		);
	}

	/** Usually the playhead, unless there is nothing left to play from there. */
	private findStart({ speed, maxTime }: { speed: number; maxTime: MediaTime }): MediaTime {
		const now = this.currentTime;
		const loop = this.getLoop();
		if (loop) {
			const isInside = speed > 0 ? now >= loop.start && now < loop.end : now > loop.start && now <= loop.end;
			if (isInside) return now;
			return speed > 0 ? loop.start : loop.end;
		}
		return speed > 0 && now >= maxTime ? ZERO_MEDIA_TIME : now;
	}

	private clampTimeToTimeline(time: MediaTime): MediaTime {
		const maxTime = this.editor.timeline.getTotalDuration();
		return clampMediaTime({ time, min: ZERO_MEDIA_TIME, max: maxTime });
	}

	private dispatchSeekEvent(time: MediaTime): void {
		if (typeof window === "undefined") {
			return;
		}
	}

	private dispatchUpdateEvent(time: MediaTime): void {
		if (typeof window === "undefined") {
			return;
		}
	}
}
