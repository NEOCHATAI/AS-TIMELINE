// Echo and reverb. Both add to the dry sound, and both ring on after it stops.

const REVERB_LINES_MS = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.7, 73.1];
const DIFFUSER_MS = [4.7, 3.6, 12.7, 9.3];
const PRE_DELAY_MS = 12;
const MIN_DECAY_SECONDS = 0.25;
const MAX_DECAY_SECONDS = 7;

/** Seconds to fade by 60 dB, from the 0..1 "size" control. */
export function reverbDecaySeconds(size: number): number {
	return MIN_DECAY_SECONDS * (MAX_DECAY_SECONDS / MIN_DECAY_SECONDS) ** size;
}

export function reverbTailSeconds(size: number): number {
	return PRE_DELAY_MS / 1000 + reverbDecaySeconds(size);
}

/** Seconds until the repeats have faded by 60 dB. */
export function echoTailSeconds({ time, feedback }: { time: number; feedback: number }): number {
	const repeats = feedback <= 0.001 ? 1 : 1 + Math.log(0.001) / Math.log(feedback);
	return Math.min(20, time * repeats);
}

class DelayLine {
	private readonly buffer: Float32Array;
	private index = 0;

	constructor(length: number) {
		this.buffer = new Float32Array(Math.max(1, Math.round(length)));
	}

	read(): number {
		return this.buffer[this.index];
	}

	write(value: number): void {
		this.buffer[this.index] = value;
		this.index = this.index + 1 === this.buffer.length ? 0 : this.index + 1;
	}
}

class Diffuser {
	private readonly line: DelayLine;

	constructor(length: number) {
		this.line = new DelayLine(length);
	}

	process(input: number): number {
		const delayed = this.line.read();
		const stored = input + delayed * 0.6;
		this.line.write(stored);
		return delayed - stored * 0.6;
	}
}

/** Feedback delay network: eight delay lines feeding each other through a mixing matrix. */
export class Reverb {
	private readonly preDelay: DelayLine;
	private readonly diffusers: Diffuser[];
	private readonly lines: DelayLine[];
	private readonly feedback: Float64Array;
	private readonly lowpass = new Float64Array(REVERB_LINES_MS.length);
	private readonly values = new Float64Array(REVERB_LINES_MS.length);
	private readonly damping: number;
	private readonly level: number;

	constructor({
		sampleRate,
		size,
		damping,
	}: {
		sampleRate: number;
		size: number;
		damping: number;
	}) {
		const scale = (sampleRate / 1000) * (0.55 + size * 0.9);
		const decay = reverbDecaySeconds(size);
		this.preDelay = new DelayLine((PRE_DELAY_MS * sampleRate) / 1000);
		this.diffusers = DIFFUSER_MS.map((ms) => new Diffuser((ms * sampleRate) / 1000));
		this.lines = REVERB_LINES_MS.map((ms) => new DelayLine(ms * scale));
		this.feedback = Float64Array.from(REVERB_LINES_MS, (ms) =>
			10 ** ((-3 * ms * scale) / sampleRate / decay),
		);
		this.damping = Math.exp((-2 * Math.PI * (16_000 - damping * 13_500)) / sampleRate);
		// A longer decay stores more energy; this keeps the loudness level across sizes.
		this.level = 0.9 / Math.sqrt(1 + decay * 6);
	}

	process({
		left,
		right,
		start,
		end,
		mixAt,
	}: {
		left: Float32Array;
		right: Float32Array;
		start: number;
		end: number;
		mixAt: (index: number) => number;
	}): void {
		const { lines, feedback, lowpass, values, damping, level } = this;
		const count = lines.length;
		for (let i = start; i < end; i++) {
			let input = this.preDelay.read();
			this.preDelay.write((left[i] + right[i]) * 0.5);
			for (const diffuser of this.diffusers) input = diffuser.process(input);

			let sum = 0;
			for (let line = 0; line < count; line++) {
				const damped = lines[line].read() * (1 - damping) + lowpass[line] * damping;
				lowpass[line] = Math.abs(damped) < 1e-15 ? 0 : damped;
				values[line] = lowpass[line] * feedback[line];
				sum += values[line];
			}
			const spread = (sum * 2) / count;
			let wetLeft = 0;
			let wetRight = 0;
			for (let line = 0; line < count; line++) {
				lines[line].write(input + values[line] - spread);
				const signed = line & 2 ? -values[line] : values[line];
				if (line & 1) wetRight += signed;
				else wetLeft += signed;
			}
			const mix = mixAt(i);
			const dry = Math.cos((mix * Math.PI) / 2);
			const wet = Math.sin((mix * Math.PI) / 2) * level * 2;
			left[i] = left[i] * dry + wetLeft * wet;
			right[i] = right[i] * dry + wetRight * wet;
		}
	}
}

export class Echo {
	private readonly left: DelayLine;
	private readonly right: DelayLine;
	private softLeft = 0;
	private softRight = 0;

	constructor(
		private readonly settings: { sampleRate: number; time: number; feedback: number },
	) {
		this.left = new DelayLine(settings.time * settings.sampleRate);
		this.right = new DelayLine(settings.time * settings.sampleRate);
	}

	process({
		left,
		right,
		start,
		end,
		mixAt,
	}: {
		left: Float32Array;
		right: Float32Array;
		start: number;
		end: number;
		mixAt: (index: number) => number;
	}): void {
		const { feedback } = this.settings;
		for (let i = start; i < end; i++) {
			const mix = mixAt(i);
			const echoLeft = this.left.read();
			const echoRight = this.right.read();
			// Each repeat loses a little treble, like a real one.
			this.softLeft += (echoLeft - this.softLeft) * 0.65;
			this.softRight += (echoRight - this.softRight) * 0.65;
			this.left.write(left[i] + this.softLeft * feedback);
			this.right.write(right[i] + this.softRight * feedback);
			left[i] += echoLeft * mix;
			right[i] += echoRight * mix;
		}
	}
}
