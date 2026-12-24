// Writes exports straight to disk while they render. A file only gets its real
// name when it is complete, so a stopped export never leaves a broken video.

import { randomBytes } from "node:crypto";
import { open, rename, rm } from "node:fs/promises";

/** What the page may ask to save, with the name the save dialog shows. */
export const SAVED_TYPES = {
	mp4: "MP4 video",
	mov: "QuickTime video",
	webm: "WebM video",
	m4a: "M4A audio",
	wav: "WAV audio",
	png: "PNG picture",
	jpg: "JPG picture",
	gif: "GIF animation",
	otio: "OpenTimelineIO timeline",
	fcpxml: "Final Cut Pro timeline",
	xml: "Premiere Pro timeline",
	edl: "Edit decision list",
	srt: "SRT captions",
	vtt: "WebVTT captions",
	txt: "Text",
	zip: "Zip archive",
	astimeline: "AS: TIMELINE project",
};

export function createExportFiles() {
	const jobs = new Map();

	function find(token) {
		const job = jobs.get(token);
		if (!job) throw new Error("No such export.");
		return job;
	}

	async function begin(target) {
		const token = randomBytes(16).toString("hex");
		const partial = `${target}.${token.slice(0, 8)}.part`;
		jobs.set(token, { target, partial, handle: await open(partial, "wx"), end: 0 });
		return token;
	}

	/** Without a position the bytes go after everything written so far. */
	async function write(token, chunk, position) {
		const job = find(token);
		const bytes = Buffer.from(chunk);
		const start = position ?? job.end;
		if (!Number.isSafeInteger(start) || start < 0) throw new Error("Bad file position.");
		job.end = Math.max(job.end, start + bytes.length);
		let written = 0;
		while (written < bytes.length) {
			const { bytesWritten } = await job.handle.write(bytes, written, bytes.length - written, start + written);
			written += bytesWritten;
		}
	}

	/** Gives the file its real name. If that fails the finished render is kept. */
	async function finish(token, { check } = {}) {
		const job = find(token);
		await job.handle.sync();
		await job.handle.close();
		jobs.delete(token);
		const problem = check?.();
		if (problem) throw new Error(`${problem} The render is kept at ${job.partial}`);
		try {
			await rename(job.partial, job.target);
		} catch (error) {
			throw new Error(`Couldn't write ${job.target} (${error.code}). The render is kept at ${job.partial}`);
		}
		return { path: job.target, bytes: job.end };
	}

	async function discard(token) {
		const job = jobs.get(token);
		if (!job) return;
		jobs.delete(token);
		await job.handle.close().catch(() => {});
		await rm(job.partial, { force: true });
	}

	return { begin, write, finish, discard };
}
