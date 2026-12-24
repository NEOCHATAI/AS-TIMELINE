import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";

// Small decoded frames for the timeline. One decode runs at a time, so filling
// a filmstrip never competes much with the preview.

const MAX_FRAMES = 600;
const MAX_OPEN_FILES = 3;
const FRAMES_PER_PASS = 24;

export interface FilmstripRequest {
	mediaId: string;
	file: File;
	/** Height of the decoded frames in device pixels. */
	height: number;
	timesMs: number[];
	/** True while something more important is happening, such as playback. */
	isBusy: () => boolean;
}

interface Consumer {
	request: FilmstripRequest;
	onFrame: () => void;
}

interface OpenFile {
	input: Input;
	sink: CanvasSink;
	firstTimestamp: number;
}

class FilmstripCache {
	/** Insertion order doubles as least-recently-used order. */
	private frames = new Map<string, ImageBitmap>();
	private unavailable = new Set<string>();
	private consumers = new Map<string, Consumer>();
	private files = new Map<string, OpenFile>();
	private running = false;

	get({ mediaId, height, timeMs }: { mediaId: string; height: number; timeMs: number }) {
		const key = frameKey(mediaId, height, timeMs);
		const frame = this.frames.get(key);
		if (frame) {
			this.frames.delete(key);
			this.frames.set(key, frame);
		}
		return frame;
	}

	/** The closest frame already decoded, to show until the exact one arrives. */
	nearest({ mediaId, height, timeMs }: { mediaId: string; height: number; timeMs: number }) {
		const prefix = `${mediaId}:${height}:`;
		let best: ImageBitmap | undefined;
		let distance = Number.POSITIVE_INFINITY;
		for (const [key, frame] of this.frames) {
			if (!key.startsWith(prefix)) continue;
			const away = Math.abs(Number(key.slice(prefix.length)) - timeMs);
			if (away < distance) {
				best = frame;
				distance = away;
			}
		}
		return best;
	}

	/** Replaces what this consumer is waiting for. */
	want({ consumerId, request, onFrame }: { consumerId: string; request: FilmstripRequest; onFrame: () => void }) {
		const current = this.consumers.get(consumerId)?.request;
		if (
			current &&
			current.mediaId === request.mediaId &&
			current.height === request.height &&
			current.timesMs.join() === request.timesMs.join()
		) {
			return;
		}
		this.consumers.set(consumerId, { request, onFrame });
		void this.run();
	}

	forget({ consumerId }: { consumerId: string }) {
		this.consumers.delete(consumerId);
	}

	private async run() {
		if (this.running) return;
		this.running = true;
		try {
			for (let job = this.nextJob(); job; job = this.nextJob()) {
				await this.decode(job);
			}
		} finally {
			this.running = false;
		}
	}

	private nextJob() {
		for (const [consumerId, { request }] of this.consumers) {
			const missing = [...new Set(request.timesMs)]
				.filter((timeMs) => {
					const key = frameKey(request.mediaId, request.height, timeMs);
					return !this.frames.has(key) && !this.unavailable.has(key);
				})
				.sort((a, b) => a - b)
				.slice(0, FRAMES_PER_PASS);
			if (missing.length > 0) return { consumerId, request, missing };
		}
		return null;
	}

	private async decode({
		consumerId,
		request,
		missing,
	}: {
		consumerId: string;
		request: FilmstripRequest;
		missing: number[];
	}) {
		const { mediaId, height } = request;
		let done = 0;
		try {
			const open = await this.open(request);
			const timestamps = missing.map((timeMs) => Math.max(timeMs / 1000, open.firstTimestamp));
			for await (const wrapped of open.sink.canvasesAtTimestamps(timestamps)) {
				const key = frameKey(mediaId, height, missing[done]);
				done++;
				if (wrapped) this.store(key, await createImageBitmap(wrapped.canvas));
				else this.unavailable.add(key);
				this.announce(mediaId);

				// The view moved on: stop and decode what is on screen now.
				if (this.consumers.get(consumerId)?.request !== request) return;
				if (request.isBusy()) await new Promise((resolve) => setTimeout(resolve, 80));
			}
		} catch (error) {
			console.warn("Could not read timeline thumbnails:", error);
		}
		// Anything the decoder never produced is not asked for again.
		for (const timeMs of missing.slice(done)) {
			this.unavailable.add(frameKey(mediaId, height, timeMs));
		}
	}

	private async open({ mediaId, file, height }: FilmstripRequest): Promise<OpenFile> {
		const key = `${mediaId}:${height}`;
		const existing = this.files.get(key);
		if (existing) return existing;

		const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) {
			input.dispose();
			throw new Error("No decodable video track");
		}
		const open = {
			input,
			sink: new CanvasSink(track, { height, poolSize: 2 }),
			firstTimestamp: await track.getFirstTimestamp(),
		};
		this.files.set(key, open);
		for (const [oldKey, old] of this.files) {
			if (this.files.size <= MAX_OPEN_FILES) break;
			old.input.dispose();
			this.files.delete(oldKey);
		}
		return open;
	}

	private store(key: string, frame: ImageBitmap) {
		this.frames.set(key, frame);
		for (const [oldKey, old] of this.frames) {
			if (this.frames.size <= MAX_FRAMES) break;
			old.close();
			this.frames.delete(oldKey);
		}
	}

	private announce(mediaId: string) {
		for (const { request, onFrame } of this.consumers.values()) {
			if (request.mediaId === mediaId) onFrame();
		}
	}
}

function frameKey(mediaId: string, height: number, timeMs: number) {
	return `${mediaId}:${height}:${timeMs}`;
}

export const filmstripCache = new FilmstripCache();
