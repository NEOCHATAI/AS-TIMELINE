// The sound of a timeline that is a clip of another one. It is mixed while it
// is read, so a clip of an hour-long timeline costs no more than one of a file.

import { SequentialSource, type StereoBlock } from "../dsp/sample-source";
import type { AudioFilePool } from "./file-source";
import { mixPlan } from "./mix";
import { openClip } from "./open-clip";
import type { MixPlan } from "./plan";

const CHUNK_FRAMES = 4_800;

export class MixSource extends SequentialSource {
	readonly sampleRate = 48_000;
	private readonly plan: MixPlan;
	private readonly files: AudioFilePool;
	private mix: AsyncGenerator<StereoBlock, void, void> | null = null;

	constructor({ plan, files }: { plan: MixPlan; files: AudioFilePool }) {
		super();
		this.plan = plan;
		this.files = files;
	}

	dispose(): void {
		void this.mix?.return();
		this.mix = null;
	}

	protected async begin(start: number): Promise<number> {
		this.dispose();
		const { plan, files, sampleRate } = this;
		this.mix = mixPlan({
			plan,
			range: { startFrame: start, endFrame: Number.MAX_SAFE_INTEGER },
			sampleRate,
			chunkFrames: CHUNK_FRAMES,
			open: (clip) => openClip({ clip, files, sampleRate }),
		});
		return start;
	}

	protected async advance(): Promise<void> {
		const next = await this.mix?.next();
		const block = next?.value ?? { left: new Float32Array(CHUNK_FRAMES), right: new Float32Array(CHUNK_FRAMES) };
		this.append(block.left, block.right);
	}
}
