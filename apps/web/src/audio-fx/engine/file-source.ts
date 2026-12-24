// Reads recordings piece by piece, so nothing is ever decoded whole just to
// play a few seconds of it.

import {
	ALL_FORMATS,
	type AudioSample,
	AudioSampleSink,
	BlobSource,
	Input,
	type InputAudioTrack,
} from "mediabunny";
import { BufferSource, type SampleSource, SequentialSource } from "../dsp/sample-source";
import { ReversedSource } from "../dsp/reversed-source";
import { MixSource } from "./mix-source";
import { mp3Delay } from "./mp3-delay";
import type { MixPlan } from "./plan";

/** Compressed formats need a few packets before they sound right. */
const DECODE_RUN_UP_SECONDS = 0.1;
/** Some containers round times to the millisecond; smaller gaps are rounding, not silence. */
const TIMESTAMP_SLACK_SECONDS = 0.012;
const SILENCE = new Float32Array(16_384);

/** A recording that can be opened. `key` stays the same while the content does. */
export interface AudioFile {
	key: string;
	load: () => Promise<Blob>;
	/** Already decoded sound, when the app has it. */
	buffer?: AudioBuffer;
	/** Play it backwards, starting from this second. */
	backwardsFrom?: number;
	/** The sound of a timeline, mixed as it is read, instead of a recording. */
	mix?: MixPlan;
}

interface OpenFile {
	input: Input | null;
	create: () => SampleSource;
}

/** Copies a decoded piece as stereo, folding surround into two channels. */
function toStereo(sample: AudioSample): { left: Float32Array; right: Float32Array } {
	const frames = sample.numberOfFrames;
	const plane = (index: number) => {
		const data = new Float32Array(frames);
		sample.copyTo(data, { planeIndex: index, format: "f32-planar" });
		return data;
	};
	const count = sample.numberOfChannels;
	const left = plane(0);
	if (count === 1) return { left, right: left };
	const right = plane(1);
	if (count >= 6) {
		const centre = plane(2);
		const sideLeft = plane(4);
		const sideRight = plane(5);
		for (let i = 0; i < frames; i++) {
			left[i] += Math.SQRT1_2 * (centre[i] + sideLeft[i]);
			right[i] += Math.SQRT1_2 * (centre[i] + sideRight[i]);
		}
	} else if (count === 4) {
		const backLeft = plane(2);
		const backRight = plane(3);
		for (let i = 0; i < frames; i++) {
			left[i] = 0.5 * (left[i] + backLeft[i]);
			right[i] = 0.5 * (right[i] + backRight[i]);
		}
	}
	return { left, right };
}

class FileSource extends SequentialSource {
	private samples: AsyncGenerator<AudioSample, void, unknown> | null = null;
	private pending: AudioSample | null = null;
	private hasEnded = false;

	constructor(
		private readonly sink: AudioSampleSink,
		readonly sampleRate: number,
		/** Frames to skip at the start of the file. */
		private readonly delay: number,
	) {
		super();
	}

	dispose(): void {
		this.pending?.close();
		this.pending = null;
		void this.samples?.return();
		this.samples = null;
	}

	protected async begin(start: number): Promise<number> {
		this.dispose();
		this.hasEnded = false;
		const seconds = (start + this.delay) / this.sampleRate - DECODE_RUN_UP_SECONDS;
		this.samples = this.sink.samples(Math.max(0, seconds));
		this.pending = await this.pull();
		if (!this.pending) return start;
		return Math.max(0, Math.min(start, this.frameOf(this.pending)));
	}

	protected async advance(): Promise<void> {
		const sample = this.pending ?? (await this.pull());
		this.pending = null;
		if (!sample) {
			this.append(SILENCE, SILENCE);
			return;
		}
		const gap = this.frameOf(sample) - this.nextFrame;
		if (gap > TIMESTAMP_SLACK_SECONDS * this.sampleRate) {
			this.pending = sample;
			const silence = SILENCE.subarray(0, Math.min(SILENCE.length, gap));
			this.append(silence, silence);
			return;
		}
		const { left, right } = toStereo(sample);
		sample.close();
		// Encoders put a little run-up before the start of the recording.
		const overlap = gap < -TIMESTAMP_SLACK_SECONDS * this.sampleRate || this.nextFrame === 0 ? Math.max(0, -gap) : 0;
		this.append(left.subarray(overlap), right.subarray(overlap));
	}

	private frameOf(sample: AudioSample): number {
		return Math.round(sample.timestamp * this.sampleRate) - this.delay;
	}

	private async pull(): Promise<AudioSample | null> {
		if (this.hasEnded || !this.samples) return null;
		try {
			const { value, done } = await this.samples.next();
			if (!done && value) return value;
		} catch (error) {
			console.warn("Stopped reading audio:", error);
		}
		this.hasEnded = true;
		return null;
	}
}

async function decodeWhole(blob: Blob): Promise<SampleSource> {
	const context = new OfflineAudioContext(2, 1, 48_000);
	return fromBuffer(await context.decodeAudioData(await blob.arrayBuffer()));
}

function fromBuffer(buffer: AudioBuffer): SampleSource {
	return new BufferSource(
		buffer.sampleRate,
		buffer.getChannelData(0),
		buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1)),
	);
}

/** Keeps files open between uses, which is most of the cost of starting playback. */
export class AudioFilePool {
	private readonly files = new Map<string, Promise<OpenFile>>();

	/** A reader of its own for one clip. Rejects if the file has no usable sound. */
	async open(file: AudioFile): Promise<SampleSource> {
		let opened = this.files.get(file.key);
		if (!opened) {
			opened = this.openFile(file);
			this.files.set(file.key, opened);
			opened.catch(() => {
				if (this.files.get(file.key) === opened) this.files.delete(file.key);
			});
		}
		const source = (await opened).create();
		return file.backwardsFrom === undefined
			? source
			: new ReversedSource(source, Math.round(file.backwardsFrom * source.sampleRate));
	}

	/** Closes files that a new plan no longer uses. */
	retain(plan: MixPlan): void {
		const keys = new Set<string>();
		const keep = ({ clips }: MixPlan) => {
			for (const { file } of clips) {
				keys.add(file.key);
				if (file.mix) keep(file.mix);
			}
		};
		keep(plan);
		for (const key of this.files.keys()) if (!keys.has(key)) this.close(key);
	}

	dispose(): void {
		for (const key of [...this.files.keys()]) this.close(key);
	}

	private close(key: string): void {
		void this.files.get(key)?.then(
			({ input }) => input?.dispose(),
			() => {},
		);
		this.files.delete(key);
	}

	private async openFile(file: AudioFile): Promise<OpenFile> {
		const { mix } = file;
		if (mix) return { input: null, create: () => new MixSource({ plan: mix, files: this }) };
		if (file.buffer) {
			const source = fromBuffer(file.buffer);
			return { input: null, create: () => source };
		}
		const blob = await file.load();
		const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
		try {
			const track = await input.getPrimaryAudioTrack();
			if (!track) throw new Error("No sound in this file");
			const sink = new AudioSampleSink(track);
			const sampleRate = await decodedSampleRate(track, sink);
			const isMp3 = track.codec === "mp3" && (await input.getFormat()).name === "MP3";
			const delay = isMp3 ? await mp3Delay(blob) : 0;
			return { input, create: () => new FileSource(sink, sampleRate, delay) };
		} catch (error) {
			input.dispose();
			console.warn("Decoding this file whole instead of streaming it:", error);
			const source = await decodeWhole(blob);
			return { input: null, create: () => source };
		}
	}
}

/** HE-AAC files can say one rate and decode to twice that, so ask the decoder. */
async function decodedSampleRate(track: InputAudioTrack, sink: AudioSampleSink): Promise<number> {
	const sample = await sink.getSample(Math.max(0, await track.getFirstTimestamp()));
	if (!sample) throw new Error("No decodable sound in this file");
	const { sampleRate } = sample;
	sample.close();
	return sampleRate;
}
