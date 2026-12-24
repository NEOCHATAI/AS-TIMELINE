/** Samples per channel, one or two channels. */
export interface AudioSignal {
	channels: Float32Array[];
	sampleRate: number;
}

export interface TimeRange {
	/** Seconds. */
	start: number;
	end: number;
}

export function signalSeconds({ channels, sampleRate }: AudioSignal): number {
	return (channels[0]?.length ?? 0) / sampleRate;
}

export function toMono({ channels }: AudioSignal): Float32Array {
	if (channels.length === 1) return channels[0];
	const mono = new Float32Array(channels[0].length);
	for (const channel of channels) {
		for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
	}
	return mono;
}

export function round(value: number, digits = 2): number {
	const scale = 10 ** digits;
	return Math.round(value * scale) / scale;
}
