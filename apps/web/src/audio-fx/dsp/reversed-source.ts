import { type SampleSource, SequentialSource } from "./sample-source";

const BLOCK_SECONDS = 2;

/** A recording played from its end. Reads the file in blocks and turns each one around. */
export class ReversedSource extends SequentialSource {
	readonly sampleRate: number;
	private readonly block: number;

	constructor(
		private readonly source: SampleSource,
		/** Frame that becomes the first one. */
		private readonly from: number,
	) {
		super();
		this.sampleRate = source.sampleRate;
		this.block = Math.round(BLOCK_SECONDS * this.sampleRate);
	}

	dispose(): void {
		this.source.dispose();
	}

	protected async begin(start: number): Promise<number> {
		return start;
	}

	protected async advance(): Promise<void> {
		const { block } = this;
		const target = { left: new Float32Array(block), right: new Float32Array(block) };
		await this.source.read({ start: this.from - this.nextFrame - block, length: block, target });
		this.append(target.left.reverse(), target.right.reverse());
	}
}
