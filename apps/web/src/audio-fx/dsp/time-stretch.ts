import { SequentialSource, type SampleSource, type StereoBlock } from "./sample-source";

const HOP_SECONDS = 0.024;
const SEARCH_SECONDS = 0.012;
/** The coarse search looks at every Nth sample, then refines around the best match. */
const COARSE = 6;

/**
 * Changes duration without changing pitch (WSOLA): overlaps short pieces of the
 * input, nudging each so its waveform lines up with the one before.
 *
 * `sourceFrameAt` says which input frame belongs at each output frame.
 */
export class TimeStretchSource extends SequentialSource {
	readonly sampleRate: number;
	private readonly hop: number;
	private readonly search: number;
	private readonly rise: Float32Array;
	private readonly candidate: StereoBlock;
	private readonly previous: StereoBlock;
	private frame = 0;
	private previousCentre: number | null = null;

	constructor(
		private readonly source: SampleSource,
		private readonly sourceFrameAt: (frame: number) => number,
	) {
		super();
		this.sampleRate = source.sampleRate;
		this.hop = Math.round(HOP_SECONDS * this.sampleRate);
		this.search = Math.round(SEARCH_SECONDS * this.sampleRate);
		this.rise = Float32Array.from(
			{ length: this.hop },
			(_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.hop),
		);
		const reach = this.hop + this.search * 2;
		this.candidate = { left: new Float32Array(reach), right: new Float32Array(reach) };
		this.previous = { left: new Float32Array(this.hop), right: new Float32Array(this.hop) };
	}

	dispose(): void {
		this.source.dispose();
	}

	protected async begin(start: number): Promise<number> {
		this.frame = Math.max(0, Math.floor(start / this.hop) - 1);
		this.previousCentre = null;
		return this.frame * this.hop;
	}

	/** Produces the output between the centres of two neighbouring pieces. */
	protected async advance(): Promise<void> {
		const { hop, search, candidate, previous, rise } = this;
		this.previousCentre ??= Math.round(this.sourceFrameAt(this.frame * hop));
		const nominal = Math.round(this.sourceFrameAt((this.frame + 1) * hop));
		await this.source.read({ start: this.previousCentre, length: hop, target: previous });
		// The next piece covers [centre - hop, centre); try centres around the nominal one.
		const windowStart = nominal - hop - search;
		await this.source.read({ start: windowStart, length: hop + search * 2, target: candidate });

		// Playing at normal speed needs no nudge, so the sound stays untouched.
		const continued = this.previousCentre - windowStart;
		const offset =
			continued === search ? search : findBestOffset({ previous, candidate, hop, search });

		const left = new Float32Array(hop);
		const right = new Float32Array(hop);
		for (let i = 0; i < hop; i++) {
			const up = rise[i];
			left[i] = previous.left[i] * (1 - up) + candidate.left[offset + i] * up;
			right[i] = previous.right[i] * (1 - up) + candidate.right[offset + i] * up;
		}
		this.append(left, right);
		this.previousCentre = windowStart + offset + hop;
		this.frame++;
	}
}

function findBestOffset({
	previous,
	candidate,
	hop,
	search,
}: {
	previous: StereoBlock;
	candidate: StereoBlock;
	hop: number;
	search: number;
}): number {
	const score = (offset: number, stride: number) => {
		let cross = 0;
		let energy = 1e-9;
		for (let i = 0; i < hop; i += stride) {
			const a = previous.left[i] + previous.right[i];
			const b = candidate.left[offset + i] + candidate.right[offset + i];
			cross += a * b;
			energy += b * b;
		}
		return cross / Math.sqrt(energy);
	};
	let best = search;
	// Ties (silence, for instance) keep the nominal position.
	let bestScore = score(search, COARSE) + 1e-9;
	for (let offset = 0; offset <= search * 2; offset += COARSE) {
		const value = score(offset, COARSE);
		if (value > bestScore) {
			best = offset;
			bestScore = value;
		}
	}
	const from = Math.max(0, best - COARSE);
	const to = Math.min(search * 2, best + COARSE);
	let refined = best;
	let refinedScore = score(best, 2);
	for (let offset = from; offset <= to; offset++) {
		const value = score(offset, 2);
		if (value > refinedScore) {
			refined = offset;
			refinedScore = value;
		}
	}
	return refined;
}
