// Rules for which files an agent may read from and write to.

import { statSync } from "node:fs";
import path from "node:path";

export const MEDIA_TYPES = {
	".mp4": "video/mp4",
	".m4v": "video/mp4",
	".mov": "video/quicktime",
	".webm": "video/webm",
	".mkv": "video/x-matroska",
	".avi": "video/x-msvideo",
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
	".m4a": "audio/mp4",
	".aac": "audio/aac",
	".ogg": "audio/ogg",
	".flac": "audio/flac",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
	".bmp": "image/bmp",
	".svg": "image/svg+xml",
};

/** What else can be brought in: looks, effects, fonts, subtitles, animations and timelines. */
const OTHER_IMPORTS = new Set(
	".cube .3dl .look .csp .fs .isf .glsl .frag .dctl .zip .ttf .otf .woff .woff2 .srt .vtt .ass .ssa .json .lottie .otio .otioz .xml .fcpxml .edl".split(" "),
);

const TIMELINE_EXTENSIONS = { ".otio": "otio", ".xml": "fcp7xml", ".fcpxml": "fcpxml", ".edl": "edl", ".srt": "srt", ".vtt": "vtt", ".txt": "chapters" };

const EXPORT_EXTENSIONS = { ".mp4": "mp4", ".mov": "mov", ".webm": "webm", ".m4a": "m4a", ".wav": "wav" };

const PICTURE_EXTENSIONS = { ".png": "png", ".jpg": "jpg", ".jpeg": "jpg" };

function requireLocalAbsolute(file) {
	if (!path.isAbsolute(file)) throw new Error(`Path must be absolute: ${file}`);
	// UNC paths would make Windows authenticate to whatever server is named.
	if (/^[\\/]{2}/.test(file)) throw new Error("Network and device paths are not allowed.");
	if (file.slice(path.parse(file).root.length).includes(":")) {
		throw new Error(`Path must not contain ":" after the drive: ${file}`);
	}
	return path.normalize(file);
}

export function checkImportPath(file) {
	const full = requireLocalAbsolute(file);
	const extension = path.extname(full).toLowerCase();
	// Without a type the app knows it isn't media.
	const mimeType = MEDIA_TYPES[extension] ?? (OTHER_IMPORTS.has(extension) ? "" : null);
	if (mimeType === null) throw new Error(`Not a supported media file: ${path.basename(full)}`);
	let stats;
	try {
		stats = statSync(full);
	} catch {
		throw new Error(`File not found: ${full}`);
	}
	if (!stats.isFile()) throw new Error(`Not a file: ${full}`);
	return { path: full, name: path.basename(full), mimeType, lastModified: Math.round(stats.mtimeMs), size: stats.size };
}

export function checkExportPath(file, { overwrite = false } = {}) {
	return checkOutput(file, { overwrite, formats: EXPORT_EXTENSIONS, message: "Export path must end in .mp4, .mov, .webm, .m4a or .wav" });
}

/** Where a frame may be saved. */
export function checkPicturePath(file, { overwrite = false } = {}) {
	return checkOutput(file, { overwrite, formats: PICTURE_EXTENSIONS, message: "The path must end in .png or .jpg" });
}

/** Where an animated GIF may be saved. */
export function checkGifPath(file, { overwrite = false } = {}) {
	return checkOutput(file, { overwrite, formats: { ".gif": "gif" }, message: "The path must end in .gif" });
}

/** Where a timeline or subtitles for another program may be written. */
export function checkTimelinePath(file, { overwrite = false } = {}) {
	return checkOutput(file, {
		overwrite,
		formats: TIMELINE_EXTENSIONS,
		message: "The path must end in .otio, .xml, .fcpxml, .edl, .srt, .vtt or .txt",
	});
}

function checkOutput(file, { overwrite, formats, message }) {
	const full = requireLocalAbsolute(file);
	const format = formats[path.extname(full).toLowerCase()];
	if (!format) throw new Error(message);
	let exists = null;
	try {
		exists = statSync(full);
	} catch {
		// Not there yet, which is the normal case.
	}
	if (exists && !exists.isFile()) throw new Error(`Not a file: ${full}`);
	if (exists && !overwrite) throw new Error(`File already exists: ${full}. Pass overwrite: true to replace it.`);
	try {
		if (!statSync(path.dirname(full)).isDirectory()) throw new Error();
	} catch {
		throw new Error(`Folder does not exist: ${path.dirname(full)}`);
	}
	return { path: full, format };
}
