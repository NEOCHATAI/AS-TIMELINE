import { ALL_FORMATS, BlobSource, Input, type InputVideoTrack } from "mediabunny";
import { BackwardReader, ForwardReader, type FrameReader, type FrameReading } from "./frame-reader";

/** Backwards preview keeps many frames at once, so it uses smaller ones. */
const PREVIEW_MAX_SIDE = 1280;
const MAX_READERS_PER_FILE = 6;
const IDLE_MS = 6000;

interface Slot {
	reader: FrameReader;
	kind: string;
	/** The clip it reads for. */
	owner: string;
	/** Picture of the timeline it was last used in. */
	pass: number;
	time: number;
	usedAt: number;
	isReleased: boolean;
}

interface OpenVideo {
	mediaId: string;
	input: Input;
	track: InputVideoTrack;
	frameRate: number;
	slots: Slot[];
}

export interface FrameQuery {
	mediaId: string;
	file: File;
	/** Seconds into the file. */
	time: number;
	/** Whose frame this is. Clips cut from one file each keep their own place in it. */
	owner?: string;
	/** Same number for everything drawn in one picture. */
	pass?: number;
	isBackwards?: boolean;
	isPreview?: boolean;
	wantsNext?: boolean;
}

/** Decoded frames for preview and export. */
export class VideoCache {
	private readonly videos = new Map<string, Promise<OpenVideo>>();
	private readonly fileIds = new WeakMap<File, number>();
	private nextFileId = 0;
	private lastPass = 0;
	private sweptAt = 0;
	/** Set while the preview plays backwards. Its clips then go through their files the other way round. */
	isRewinding = false;

	/** A number for `pass` that hasn't been used yet. */
	startPass(): number {
		return ++this.lastPass;
	}

	async getFrameAt(query: FrameQuery): Promise<FrameReading["frame"] | null> {
		return (await this.getFrames(query))?.frame ?? null;
	}

	/** The frame on screen at a time and, when asked for, the one after it. */
	async getFrames({
		mediaId,
		file,
		time,
		owner = "",
		pass = this.startPass(),
		isBackwards = false,
		isPreview = false,
		wantsNext = false,
	}: FrameQuery): Promise<FrameReading | null> {
		const video = await this.open({ mediaId, file });
		const goesBack = isPreview && this.isRewinding ? !isBackwards : isBackwards;
		const kind = goesBack ? (isPreview ? "backwards-small" : "backwards") : "forwards";
		const slot = this.claim({ video, kind, owner, pass, time });
		this.releaseIdle();
		return slot.reader.read({ time, wantsNext });
	}

	/** Closes a file, and the cut-outs and light copy that belong to it ("id.name"). */
	clearVideo({ mediaId }: { mediaId: string }): void {
		for (const [key, opening] of this.videos) {
			if (!key.startsWith(`${mediaId}:`) && !key.startsWith(`${mediaId}.`)) continue;
			this.videos.delete(key);
			void opening.then(close, () => {});
		}
	}

	clearAll(): void {
		for (const opening of this.videos.values()) void opening.then(close, () => {});
		this.videos.clear();
	}

	private claim({
		video,
		kind,
		owner,
		pass,
		time,
	}: {
		video: OpenVideo;
		kind: string;
		owner: string;
		pass: number;
		time: number;
	}): Slot {
		const slots = video.slots.filter((slot) => slot.kind === kind);
		const free = slots.filter((slot) => slot.pass !== pass);
		const oldest = (from: Slot[]) => from.toSorted((a, b) => a.usedAt - b.usedAt)[0];
		const slot =
			slots.find((one) => one.pass === pass && one.time === time) ??
			free.find((one) => one.owner === owner) ??
			// The next clip carries on where this one stopped.
			free.find((one) => one.reader.follows(time)) ??
			oldest(free.filter((one) => pass - one.pass > 1)) ??
			(slots.length < MAX_READERS_PER_FILE ? this.addSlot({ video, kind }) : (oldest(free) ?? oldest(slots)));
		return Object.assign(slot, { owner, pass, time, usedAt: performance.now(), isReleased: false });
	}

	private addSlot({ video, kind }: { video: OpenVideo; kind: string }): Slot {
		const { track, frameRate } = video;
		const { displayWidth: width, displayHeight: height } = track;
		const scale = kind === "backwards-small" ? Math.min(1, PREVIEW_MAX_SIDE / Math.max(width, height)) : 1;
		const reader =
			kind === "forwards"
				? new ForwardReader(track)
				: new BackwardReader(track, {
						frameRate,
						size: { width: Math.round(width * scale), height: Math.round(height * scale) },
					});
		const slot: Slot = { reader, kind, owner: "", pass: 0, time: Number.NaN, usedAt: 0, isReleased: false };
		video.slots.push(slot);
		return slot;
	}

	/** Decoders are scarce, so ones that haven't been needed for a while are closed. */
	private releaseIdle(): void {
		const now = performance.now();
		if (now - this.sweptAt < 2000) return;
		this.sweptAt = now;
		for (const opening of this.videos.values()) {
			void opening.then(
				({ slots }) => {
					for (const slot of slots) {
						if (slot.isReleased || now - slot.usedAt < IDLE_MS) continue;
						slot.isReleased = true;
						slot.reader.release();
					}
				},
				() => {},
			);
		}
	}

	private open({ mediaId, file }: { mediaId: string; file: File }): Promise<OpenVideo> {
		let fileId = this.fileIds.get(file);
		if (fileId === undefined) {
			fileId = this.nextFileId++;
			this.fileIds.set(file, fileId);
		}
		const key = `${mediaId}:${fileId}`;
		const known = this.videos.get(key);
		if (known) return known;
		const opening = openVideo({ mediaId, file });
		this.videos.set(key, opening);
		opening.catch(() => this.videos.delete(key));
		return opening;
	}
}

function close({ slots, input }: OpenVideo): void {
	for (const { reader } of slots) reader.release();
	input.dispose();
}

async function openVideo({ mediaId, file }: { mediaId: string; file: File }): Promise<OpenVideo> {
	const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) throw new Error("No video track found");
		if (!(await track.canDecode())) throw new Error("Video codec not supported for decoding");
		const { averagePacketRate } = await track.computePacketStats(120);
		const frameRate = Math.min(240, Math.max(1, averagePacketRate || 30));
		return { mediaId, input, track, frameRate, slots: [] };
	} catch (error) {
		input.dispose();
		console.error(`Failed to open video ${mediaId}:`, error);
		throw error;
	}
}

export const videoCache = new VideoCache();
