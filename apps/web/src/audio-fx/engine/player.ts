// Plays a mix plan live, in step with the app's playback clock. Clips are
// prepared a little ahead in small pieces that join on whole samples, and an
// edit while playing only swaps the clips it changed.

import { createAudioMasteringChain } from "@/media/audio-mastering";
import { tailSeconds } from "../clip-processor";
import type { ClipStream } from "../clip-stream";
import type { StereoBlock } from "../dsp/sample-source";
import { AudioFilePool } from "./file-source";
import { createMixGraph, type MixGraph } from "./graph";
import {
	LevelTap,
	type LoudnessReading,
	LoudnessTap,
	type MeterReading,
	SILENT_READING,
} from "./meter";
import { openClip } from "./open-clip";
import type { ClipPlan, MixPlan } from "./plan";

/** Soonest that new sound can start; anything less risks a dropped start. */
const LEAD_SECONDS = 0.02;
/** Sound kept ready ahead of the playhead. Browsers slow timers of hidden windows to 1 s. */
const LOOKAHEAD_SECONDS = 2;
const OPEN_AHEAD_SECONDS = 4;
const TICK_MS = 100;
const CHUNK_FRAMES = 8192;
/** Prepared while paused: enough to cover opening the audio device and reading on. */
const WARM_CHUNKS = 2;
const MAX_WARM_CLIPS = 16;
const SWAP_SECONDS = 0.012;
const MAX_DRIFT_SECONDS = 0.06;
const IDLE_SUSPEND_MS = 20_000;
/** Behind by more than this, it is quicker to jump than to catch up. */
const JUMP_SECONDS = 0.75;

export const MASTER_METER = "master";

interface Chunk {
	frame: number;
	block: StereoBlock;
}

interface Voice {
	clip: ClipPlan;
	stream: ClipStream | null;
	output: GainNode | null;
	sources: Set<AudioBufferSourceNode>;
	warm: Chunk[];
	/** Frame the voice was prepared to start from while paused. */
	warmFrame: number | null;
	/** The version of this clip that keeps sounding until this one is ready. */
	replaces: Voice | null;
	isBusy: boolean;
	isDone: boolean;
	isClosed: boolean;
}

const createVoice = (clip: ClipPlan): Voice => ({
	clip,
	stream: null,
	output: null,
	sources: new Set(),
	warm: [],
	warmFrame: null,
	replaces: null,
	isBusy: false,
	isDone: false,
	isClosed: false,
});

export interface MeterHandle {
	read: () => MeterReading;
	dispose: () => void;
}

export class MixPlayer {
	private readonly files = new AudioFilePool();
	private readonly graph: MixGraph;
	private readonly output: AudioNode;
	private readonly monitor: GainNode;
	private readonly rate: number;
	private plan: MixPlan = { clips: [], tracks: [], masterVolumeDb: 0 };
	private voices = new Map<string, Voice>();
	private anchor: { time: number; at: number } | null = null;
	/** Context frame minus timeline frame. */
	private offset = 0;
	private session = 0;
	private timer: ReturnType<typeof setInterval> | null = null;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	private loudness: LoudnessTap | null = null;
	private loudnessUsers = 0;
	private startedAt = 0;
	private firstSoundMs: number | null = null;

	constructor(private readonly context: AudioContext) {
		this.rate = context.sampleRate;
		this.monitor = context.createGain();
		this.monitor.connect(context.destination);
		this.output = context.createGain();
		this.output.connect(this.monitor);
		const { input } = createAudioMasteringChain({
			audioContext: context,
			destination: this.output,
		});
		this.graph = createMixGraph({ context, destination: input });
		this.scheduleIdle();
	}

	get isPlaying(): boolean {
		return this.anchor !== null;
	}

	/** Milliseconds from the last start until its first sample left the speakers. */
	get lastStartMs(): number | null {
		return this.firstSoundMs;
	}

	setMonitorVolume(volume: number): void {
		this.monitor.gain.setTargetAtTime(volume, this.context.currentTime, 0.01);
	}

	/** Fader moves that aren't saved yet, heard straight away. */
	previewMix(mix: Pick<MixPlan, "tracks" | "masterVolumeDb">): void {
		this.graph.update(mix);
	}

	setPlan(plan: MixPlan): void {
		this.plan = plan;
		this.graph.update(plan);
		this.files.retain(plan);
		const clips = new Map(plan.clips.map((clip) => [clip.id, clip]));
		for (const [id, voice] of [...this.voices]) {
			const clip = clips.get(id);
			if (clip?.key === voice.clip.key) continue;
			this.voices.delete(id);
			if (clip && this.isPlaying && this.isSounding(clip)) this.swap(voice, clip);
			else this.close(voice);
		}
		if (this.isPlaying) this.tick();
	}

	/** Gets the sound at a paused playhead ready, so playing from there is immediate. */
	async warm(time: number): Promise<void> {
		if (this.isPlaying) return;
		const session = ++this.session;
		const frame = Math.round(time * this.rate);
		if (this.context.state === "suspended") void this.context.resume();
		this.scheduleIdle();
		const near = this.plan.clips
			.filter(({ timing }) => timing.start < time + 0.5 && timing.end > time)
			.slice(0, MAX_WARM_CLIPS);
		const wanted = new Set(near.map(({ id }) => id));
		for (const [id, voice] of [...this.voices]) {
			if (wanted.has(id) && voice.warmFrame === frame) continue;
			this.voices.delete(id);
			this.close(voice);
		}
		for (const clip of near) {
			if (this.session !== session) return;
			if (this.voices.has(clip.id)) continue;
			const voice = createVoice(clip);
			voice.warmFrame = frame;
			voice.isBusy = true;
			this.voices.set(clip.id, voice);
			try {
				if (!(await this.open(voice, frame))) continue;
				while (voice.warm.length < WARM_CHUNKS && !voice.isClosed) {
					const chunk = await voice.stream?.next(CHUNK_FRAMES);
					if (!chunk) break;
					voice.warm.push(chunk);
				}
			} finally {
				voice.isBusy = false;
			}
			if (this.isPlaying) this.tick();
		}
	}

	/** Plays from a timeline second that the picture showed at `at` (performance.now). */
	async start({ time, at }: { time: number; at: number }): Promise<void> {
		const isRestart = this.isPlaying;
		const frame = Math.round(time * this.rate);
		const session = ++this.session;
		for (const [id, voice] of [...this.voices]) {
			if (voice.warmFrame === frame) continue;
			this.voices.delete(id);
			this.close(voice);
		}
		this.anchor = { time, at };
		this.firstSoundMs = null;
		this.startedAt = at;
		if (!isRestart) this.loudness?.reset();
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = null;
		if (this.context.state !== "running") {
			await this.context.resume();
			if (this.session !== session || !this.anchor) return;
		}
		this.offset = this.expectedOffset();
		this.tick();
		this.timer ??= setInterval(() => this.tick(), TICK_MS);
	}

	stop(): void {
		this.session++;
		this.anchor = null;
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
		for (const voice of this.voices.values()) this.close(voice);
		this.voices.clear();
		this.scheduleIdle();
	}

	createMeter(id: string): MeterHandle {
		const node = () => (id === MASTER_METER ? this.output : this.graph.trackOutput(id));
		let source = node();
		let tap = new LevelTap(this.context, source);
		return {
			read: () => {
				if (!this.isPlaying) return SILENT_READING;
				if (node() !== source) {
					source = node();
					tap.dispose();
					tap = new LevelTap(this.context, source);
				}
				return tap.read();
			},
			dispose: () => tap.dispose(),
		};
	}

	/** Loudness is only measured between this call and its returned release. */
	watchLoudness(): () => void {
		this.loudnessUsers++;
		this.loudness ??= new LoudnessTap(this.context, this.output);
		return () => {
			this.loudnessUsers--;
			if (this.loudnessUsers > 0) return;
			this.loudness?.dispose();
			this.loudness = null;
		};
	}

	readLoudness(): LoudnessReading {
		return this.loudness?.read() ?? { momentary: null, shortTerm: null, integrated: null };
	}

	dispose(): void {
		this.stop();
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.files.dispose();
		this.loudness?.dispose();
		void this.context.close();
	}

	private scheduleIdle(): void {
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => {
			if (!this.isPlaying && this.context.state === "running") void this.context.suspend();
		}, IDLE_SUSPEND_MS);
	}

	/** Where the timeline should sit on the audio clock to be heard as it is seen. */
	private expectedOffset(): number {
		if (!this.anchor) return this.offset;
		const { currentTime, baseLatency, outputLatency } = this.context;
		const latency = Math.min(0.3, outputLatency || baseLatency || 0);
		const sinceAnchor = (performance.now() - this.anchor.at) / 1000;
		return Math.round((currentTime - latency - sinceAnchor - this.anchor.time) * this.rate);
	}

	/** First timeline frame that can still be scheduled. */
	private nextFrame(): number {
		return Math.ceil((this.context.currentTime + LEAD_SECONDS) * this.rate) - this.offset;
	}

	private isSounding({ timing }: ClipPlan): boolean {
		const now = this.nextFrame() / this.rate;
		return timing.start <= now + 0.05 && timing.end > now;
	}

	private tick(): void {
		if (!this.anchor || this.context.state !== "running") return;
		const expected = this.expectedOffset();
		if (Math.abs(expected - this.offset) > MAX_DRIFT_SECONDS * this.rate) {
			const now = performance.now();
			const time = this.anchor.time + (now - this.anchor.at) / 1000;
			void this.start({ time, at: now });
			return;
		}
		this.loudness?.step();
		const now = this.nextFrame() / this.rate;
		for (const clip of this.plan.clips) {
			if (clip.timing.start > now + OPEN_AHEAD_SECONDS) continue;
			let voice = this.voices.get(clip.id);
			if (!voice) {
				if (clip.timing.end + tailSeconds(clip.sound.peak) <= now) continue;
				voice = createVoice(clip);
				this.voices.set(clip.id, voice);
			}
			void this.feed(voice);
		}
	}

	private swap(old: Voice, clip: ClipPlan): void {
		const voice = createVoice(clip);
		// An unfinished swap hands over what was sounding before it.
		voice.replaces = old.output ? old : old.replaces;
		if (!old.output) {
			old.replaces = null;
			this.close(old);
		}
		this.voices.set(clip.id, voice);
	}

	private async open(voice: Voice, frame: number): Promise<boolean> {
		const stream = await openClip({ clip: voice.clip, files: this.files, sampleRate: this.rate });
		if (!stream || voice.isClosed) {
			stream?.dispose();
			voice.isDone = true;
			return false;
		}
		voice.stream = stream;
		await stream.seek(Math.max(frame, stream.position));
		return !voice.isClosed;
	}

	private async feed(voice: Voice): Promise<void> {
		if (voice.isBusy || voice.isDone || voice.isClosed) return;
		voice.isBusy = true;
		const session = this.session;
		const isCurrent = () => !voice.isClosed && this.session === session;
		try {
			voice.warmFrame = null;
			for (const chunk of voice.warm.splice(0)) this.schedule(voice, chunk);
			if (!voice.stream && !(await this.open(voice, this.nextFrame()))) return;
			while (voice.stream && isCurrent()) {
				const next = this.nextFrame();
				if (voice.stream.position > next + LOOKAHEAD_SECONDS * this.rate) return;
				if (voice.stream.position < next - JUMP_SECONDS * this.rate) await voice.stream.seek(next);
				const chunk = await voice.stream.next(CHUNK_FRAMES);
				if (!isCurrent()) return;
				if (!chunk) {
					voice.isDone = true;
					voice.stream.dispose();
					this.release(voice);
					return;
				}
				this.schedule(voice, chunk);
			}
		} catch (error) {
			console.warn("Stopped playing a clip's audio:", error);
			voice.isDone = true;
		} finally {
			voice.isBusy = false;
			if (voice.isDone) this.release(voice);
		}
	}

	private schedule(voice: Voice, { frame, block }: Chunk): void {
		const skip = Math.max(0, this.nextFrame() - frame);
		const length = block.left.length - skip;
		if (length <= 0) return;
		const { context, rate } = this;
		const buffer = context.createBuffer(2, length, rate);
		buffer.copyToChannel(block.left.subarray(skip) as Float32Array<ArrayBuffer>, 0);
		buffer.copyToChannel(block.right.subarray(skip) as Float32Array<ArrayBuffer>, 1);
		const when = (frame + skip + this.offset) / rate;
		const node = context.createBufferSource();
		node.buffer = buffer;
		if (!voice.output) this.connect(voice, when, frame + skip > (voice.stream?.startFrame ?? 0));
		if (voice.output) node.connect(voice.output);
		voice.sources.add(node);
		node.onended = () => {
			voice.sources.delete(node);
			node.disconnect();
		};
		node.start(when);
		this.noteFirstSound(when);
	}

	private connect(voice: Voice, when: number, isMidClip: boolean): void {
		const output = this.context.createGain();
		output.connect(this.graph.trackInput(voice.clip.trackId));
		if (isMidClip) {
			output.gain.setValueAtTime(0, when);
			output.gain.linearRampToValueAtTime(1, when + SWAP_SECONDS);
		}
		voice.output = output;
		if (voice.replaces) this.close(voice.replaces, when);
		voice.replaces = null;
	}

	/** Lets go of the older version of a clip when its replacement has nothing to play. */
	private release(voice: Voice): void {
		if (voice.replaces) this.close(voice.replaces);
		voice.replaces = null;
	}

	private close(voice: Voice, when = this.context.currentTime): void {
		if (voice.isClosed) return;
		voice.isClosed = true;
		voice.warm = [];
		voice.stream?.dispose();
		this.release(voice);
		const { output, sources } = voice;
		if (!output) return;
		const end = when + SWAP_SECONDS;
		output.gain.cancelScheduledValues(when);
		output.gain.setValueAtTime(1, when);
		output.gain.linearRampToValueAtTime(0, end);
		for (const source of sources) source.stop(end);
		setTimeout(() => output.disconnect(), (end - this.context.currentTime) * 1000 + 100);
	}

	private noteFirstSound(when: number): void {
		if (this.firstSoundMs !== null) return;
		const { currentTime, baseLatency, outputLatency } = this.context;
		const heardIn = Math.max(0, when - currentTime) + (outputLatency || baseLatency || 0);
		this.firstSoundMs = performance.now() - this.startedAt + heardIn * 1000;
	}
}
