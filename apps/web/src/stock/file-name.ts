const ENDINGS: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"image/avif": "avif",
	"image/gif": "gif",
	"video/mp4": "mp4",
	"video/webm": "webm",
	"video/quicktime": "mov",
	"audio/mpeg": "mp3",
	"audio/ogg": "ogg",
	"audio/wav": "wav",
	"audio/x-wav": "wav",
	"audio/flac": "flac",
	"audio/x-flac": "flac",
	"audio/mp4": "m4a",
	"audio/aac": "aac",
	"audio/webm": "weba",
};

/** A title as a file name that every system accepts, with the ending of what really arrived. */
export function stockFileName({ title, mimeType }: { title: string; mimeType: string }): string {
	const ending = ENDINGS[mimeType] ?? "bin";
	const name = title
		.replace(/[<>:"/\\|?*\p{Cc}]/gu, " ")
		.replace(new RegExp(`\\.(?:${ending}|jpe?g|png|webp|webm|ogv|og[ag]|mp[34]|wav|flac|opus|mov)$`, "i"), "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80)
		.replace(/[. ]+$/, "");
	return `${name || "Stock media"}.${ending}`;
}
