// Opens a microphone and hands over its sound as plain samples, together with
// the moment on the wall clock at which the first of them arrived.

/** Stands for whatever microphone the system has chosen. */
export const DEFAULT_MICROPHONE = "default";

/** The clocks are compared only at the start: over an hour they drift apart. */
const CLOCK_CHECK_MS = 10_000;
const LAST_SOUND_TIMEOUT_MS = 500;

// Runs in the audio thread, so a busy page can't tear holes into a recording.
const WORKLET = `
class VoiceCapture extends AudioWorkletProcessor {
	constructor() {
		super();
		this.samples = new Float32Array(2048);
		this.filled = 0;
		this.frame = 0;
		this.hasStarted = false;
		this.isDone = false;
		this.port.onmessage = () => {
			this.send();
			this.isDone = true;
			this.port.postMessage({ isLast: true });
		};
	}
	send() {
		if (this.filled === 0) return;
		const samples = this.samples.slice(0, this.filled);
		this.port.postMessage({ frame: this.frame, samples }, [samples.buffer]);
		this.filled = 0;
	}
	process([input]) {
		if (this.isDone) return false;
		if (input.length === 0 && !this.hasStarted) return true;
		this.hasStarted = true;
		// A block without sound still counts, or everything after it would move.
		const length = input.length > 0 ? input[0].length : 128;
		if (this.filled === 0) this.frame = currentFrame;
		for (let i = 0; i < length; i++) {
			let sum = 0;
			for (const channel of input) sum += channel[i];
			this.samples[this.filled + i] = input.length > 0 ? sum / input.length : 0;
		}
		this.filled += length;
		if (this.filled + length > this.samples.length) this.send();
		return true;
	}
}
registerProcessor("voice-capture", VoiceCapture);
`;

type CaptureMessage = { isLast: true } | { isLast?: undefined; frame: number; samples: Float32Array };

export interface MicrophoneOptions {
	deviceId: string;
	/** Takes the sound of the speakers out of the recording. */
	removesEcho: boolean;
	reducesNoise: boolean;
	onSound?: (samples: Float32Array) => void;
	/** Unplugged, or taken away by the system. */
	onLost?: () => void;
}

export interface Microphone {
	sampleRate: number;
	latencySeconds: number;
	/** Wall clock when the first sample arrived. Null while there is none. */
	firstSampleAtMs(): number | null;
	/** Loudest sample of the last moment, 0 to 1. */
	level(): number;
	/** Waits for the sound that is still on its way. */
	finish(): Promise<void>;
	close(): void;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function peakOf(samples: Float32Array): number {
	let peak = 0;
	for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
	return peak;
}

export async function openMicrophone({ deviceId, removesEcho, reducesNoise, onSound, onLost }: MicrophoneOptions): Promise<Microphone> {
	const stream = await navigator.mediaDevices.getUserMedia({
		audio: {
			// Not "exact": if it was unplugged, the default one is better than an error.
			...(deviceId === DEFAULT_MICROPHONE ? {} : { deviceId: { ideal: deviceId } }),
			channelCount: { ideal: 1 },
			echoCancellation: removesEcho,
			noiseSuppression: reducesNoise,
			autoGainControl: reducesNoise,
		},
	});
	const track = stream.getAudioTracks()[0];
	const context = new AudioContext({ latencyHint: "interactive" });
	const close = () => {
		track.onended = null;
		for (const each of stream.getTracks()) each.stop();
		if (context.state !== "closed") void context.close();
	};

	try {
		const module = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
		try {
			await context.audioWorklet.addModule(module);
		} finally {
			URL.revokeObjectURL(module);
		}
		await context.resume();

		const capture = new AudioWorkletNode(context, "voice-capture", { numberOfInputs: 1, numberOfOutputs: 1 });
		const openedAt = performance.now();
		let clockOffsetMs = Number.POSITIVE_INFINITY;
		let firstFrame: number | null = null;
		let level = 0;
		let onLast = () => {};

		capture.port.onmessage = ({ data }: MessageEvent<CaptureMessage>) => {
			if (data.isLast) {
				onLast();
				return;
			}
			const now = performance.now();
			// The audio clock moves in steps, so it is right just after one: the smallest gap.
			if (now - openedAt < CLOCK_CHECK_MS) clockOffsetMs = Math.min(clockOffsetMs, now - context.currentTime * 1000);
			firstFrame ??= data.frame;
			level = peakOf(data.samples);
			onSound?.(data.samples);
		};
		track.onended = () => onLost?.();
		// It puts out silence. Without a way to the speakers it would not run at all.
		context.createMediaStreamSource(stream).connect(capture).connect(context.destination);

		const latencySeconds = (track.getSettings() as MediaTrackSettings & { latency?: number }).latency ?? 0;
		return {
			sampleRate: context.sampleRate,
			latencySeconds,
			firstSampleAtMs: () => (firstFrame === null ? null : (firstFrame / context.sampleRate) * 1000 + clockOffsetMs),
			level: () => level,
			finish: async () => {
				await wait(latencySeconds * 1000 + 30);
				await Promise.race([
					new Promise<void>((resolve) => {
						onLast = resolve;
						capture.port.postMessage("stop");
					}),
					wait(LAST_SOUND_TIMEOUT_MS),
				]);
			},
			close,
		};
	} catch (error) {
		close();
		throw error;
	}
}

export interface MicrophoneChoice {
	id: string;
	name: string;
}

export async function listMicrophones(): Promise<MicrophoneChoice[]> {
	const devices = await navigator.mediaDevices.enumerateDevices();
	return devices
		.filter(({ kind, deviceId }) => kind === "audioinput" && deviceId !== "" && deviceId !== DEFAULT_MICROPHONE && deviceId !== "communications")
		.map(({ deviceId, label }, index) => ({ id: deviceId, name: label || `Microphone ${index + 1}` }));
}
