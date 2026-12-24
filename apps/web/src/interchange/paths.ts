// File locations as other editors write them. These strings are only ever
// compared and shown: nothing in a timeline file is opened by its path.

function decodePercent(text: string): string {
	try {
		return decodeURIComponent(text);
	} catch {
		// A stray "%" in a hand-written path: decode the pieces that are valid.
		return text.replace(/(?:%[0-9a-f]{2})+/gi, (part) => {
			try {
				return decodeURIComponent(part);
			} catch {
				return part;
			}
		});
	}
}

/** "file://localhost/D%3a/a%20b.mov" and friends as an ordinary path. */
export function pathFromUrl(url: string): string {
	const text = url.trim();
	const match = /^file:\/\/([^/\\]*)(.*)$/i.exec(text);
	if (!match) return /^[a-z][a-z0-9+.-]+:\/\//i.test(text) ? text : decodeIfUrl(text);
	const host = match[1];
	const path = decodePercent(match[2]);
	if (/^[a-z](?::|%3a)$/i.test(host)) return `${host[0]}:${path}`;
	if (host && host.toLowerCase() !== "localhost") return `//${host}${path}`;
	return path.replace(/^\/+(?=[a-z]:)/i, "");
}

const decodeIfUrl = (text: string) =>
	/%[0-9a-f]{2}/i.test(text) && !text.includes(" ") ? decodePercent(text) : text;

export const splitPath = (path: string) => path.split(/[\\/]+/).filter(Boolean);

export const baseName = (path: string) => splitPath(path).at(-1) ?? path;

export const fileStem = (name: string) => name.replace(/\.[a-z0-9]{1,5}$/i, "");

export const fileExtension = (name: string) =>
	/\.([a-z0-9]{1,10})$/i.exec(name)?.[1].toLowerCase() ?? "";

export function joinPath({
	folder,
	name,
}: {
	folder?: string;
	name: string;
}): string {
	const trimmed = folder?.trim().replace(/[\\/]+$/, "");
	return trimmed ? `${trimmed.replaceAll("\\", "/")}/${name}` : name;
}

function withLeadingSlash(path: string): string {
	const forward = path.replaceAll("\\", "/");
	return forward.startsWith("/") ? forward : `/${forward}`;
}

/**
 * Premiere only decodes escapes for spaces, "%", control characters and
 * non-ASCII letters. Anything else escaped ("&" as %26) breaks its file links.
 */
export function toFcp7Url(path: string): string {
	const escaped = withLeadingSlash(path)
		.replace(/^\/([a-z]):/i, "/$1%3a")
		.replace(/%(?!3a)|[^\x21-\x7e]/g, (character) =>
			character === "%" ? "%25" : encodeURIComponent(character),
		);
	return `file://localhost${escaped}`;
}

export function toFileUrl(path: string): string {
	const encoded = withLeadingSlash(path)
		.split("/")
		.map((part) => encodeURIComponent(part).replace(/^([a-z])%3A$/i, "$1:"))
		.join("/");
	return `file://${encoded}`;
}

const VIDEO = new Set(
	"mp4 mov m4v mkv webm avi mxf mts m2ts mpg mpeg wmv flv r3d braw crm ari dv 3gp ogv ts".split(" "),
);
const AUDIO = new Set("wav mp3 aac m4a aif aiff flac ogg oga opus wma caf bwf".split(" "));
const IMAGE = new Set(
	"png jpg jpeg gif webp avif bmp tif tiff psd svg heic heif tga dpx exr ai".split(" "),
);

export function mediaKindFromName(name: string): "video" | "audio" | "image" | null {
	const extension = fileExtension(name);
	if (VIDEO.has(extension)) return "video";
	if (AUDIO.has(extension)) return "audio";
	if (IMAGE.has(extension)) return "image";
	return null;
}
