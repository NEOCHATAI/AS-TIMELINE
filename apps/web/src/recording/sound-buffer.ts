import { toInt16 } from "./wav";

/** About ten seconds at 48 kHz. */
const FRAMES_PER_BLOB = 480_000;

/** Collects a recording as it comes in. Blobs can live on disk, so long takes stay light. */
export class SoundBuffer {
	private blobs: Blob[] = [];
	private recent: Array<Int16Array<ArrayBuffer>> = [];
	private recentFrames = 0;
	private total = 0;

	get frames(): number {
		return this.total;
	}

	add({ samples }: { samples: Float32Array }): void {
		this.recent.push(toInt16({ samples }));
		this.recentFrames += samples.length;
		this.total += samples.length;
		if (this.recentFrames >= FRAMES_PER_BLOB) this.pack();
	}

	/** Raw 16-bit samples of everything so far. */
	toBlob(): Blob {
		this.pack();
		return new Blob(this.blobs);
	}

	private pack(): void {
		if (this.recentFrames === 0) return;
		this.blobs.push(new Blob(this.recent));
		this.recent = [];
		this.recentFrames = 0;
	}
}
