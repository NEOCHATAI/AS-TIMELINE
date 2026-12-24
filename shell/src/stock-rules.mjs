// What the stock library may ask for on the internet. The page never picks an
// address for a search: it says what it looks for, and the address is built here.

/** Sent as the client name. It says what this is, not who uses it. */
export const STOCK_CLIENT = "DesktopVideoEditor/1.0 (stock media search)";

export const MAX_MEDIA_BYTES = 500 * 1024 * 1024;

/** Where searches go. All three are open to anyone, without a key. */
const SEARCH_HOSTS = new Set(["api.openverse.org", "commons.wikimedia.org", "images-api.nasa.gov"]);

/** Where the files and the small pictures of the results are kept. */
export const FILE_HOSTS = [
	"upload.wikimedia.org",
	"thumb.wikimedia.org",
	"images-assets.nasa.gov",
	"live.staticflickr.com",
	"cdn.freesound.org",
];
const FILE_HOST_SET = new Set(FILE_HOSTS);
const OPENVERSE_PICTURE = /^\/v1\/(?:images|audio)\/[0-9a-f-]{36}\/thumb\/$/;

function parse(url) {
	if (typeof url !== "string" || url.length > 4000) return null;
	const parsed = URL.canParse(url) ? new URL(url) : null;
	const isPlain = parsed?.protocol === "https:" && !parsed.port && !parsed.username && !parsed.password;
	return isPlain ? parsed : null;
}

export const isSearchUrl = (url) => SEARCH_HOSTS.has(parse(url)?.hostname);

/** Exact hosts only, so a look-alike such as upload.wikimedia.org.example fails. */
export function isFileUrl(url) {
	const parsed = parse(url);
	if (!parsed) return false;
	return FILE_HOST_SET.has(parsed.hostname) || (parsed.hostname === "api.openverse.org" && OPENVERSE_PICTURE.test(parsed.pathname));
}

function words(value) {
	const text = typeof value === "string" ? value.replace(/\p{Cc}/gu, " ").trim() : "";
	if (!text || text.length > 120) throw new Error("Search for 1 to 120 characters.");
	return text;
}

function page(value) {
	if (!Number.isInteger(value) || value < 1 || value > 50) throw new Error("There is no such page.");
	return value;
}

function oneOf(value, choices) {
	if (!Object.hasOwn(choices, value)) throw new Error("Unknown kind of search.");
	return choices[value];
}

function address(base, parameters) {
	const url = new URL(base);
	for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, String(value));
	return url.href;
}

const COMMONS = "https://commons.wikimedia.org/w/api.php";
const COMMONS_PAGE = 20;
/** Sizes the picture server makes. Others are refused there. */
const COMMONS_WIDTHS = new Set([330, 1920, 3840]);

const BUILDERS = {
	openverse: ({ kind, query, page: number, withShareAlike }) =>
		address(`https://api.openverse.org/v1/${oneOf(kind, { image: "images", audio: "audio" })}/`, {
			q: words(query),
			license: withShareAlike === true ? "cc0,pdm,by,by-sa" : "cc0,pdm,by",
			// Only collections whose files are on the hosts above.
			source: oneOf(kind, { image: "flickr", audio: "freesound,wikimedia_audio" }),
			page: page(number),
			page_size: 20,
		}),
	"commons-search": ({ kind, query, page: number, withShareAlike }) =>
		address(COMMONS, {
			action: "query",
			format: "json",
			formatversion: 2,
			list: "search",
			srnamespace: 6,
			srsearch: `${words(query)} filetype:${oneOf(kind, { image: "bitmap", video: "video", audio: "audio" })} haslicense:unrestricted|attribution${withShareAlike === true ? "|attribution-same-license" : ""}`,
			srlimit: COMMONS_PAGE,
			sroffset: (page(number) - 1) * COMMONS_PAGE,
			srprop: "",
		}),
	"commons-files": ({ ids, width }) => {
		if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) throw new Error("Unknown files.");
		if (!COMMONS_WIDTHS.has(width)) throw new Error("Unknown picture size.");
		return address(COMMONS, {
			action: "query",
			format: "json",
			formatversion: 2,
			prop: "videoinfo",
			viprop: "url|mime|size|extmetadata|derivatives",
			viextmetadatalanguage: "en",
			viurlwidth: width,
			pageids: ids.join("|"),
		});
	},
	"nasa-search": ({ kind, query, page: number }) =>
		address("https://images-api.nasa.gov/search", { q: words(query), media_type: oneOf(kind, { image: "image", video: "video" }), page: page(number), page_size: 20 }),
	"nasa-files": ({ id }) => {
		if (typeof id !== "string" || id.length > 300 || /^\.*$/.test(id)) throw new Error("Unknown file.");
		return `https://images-api.nasa.gov/asset/${encodeURIComponent(id)}`;
	},
};

/** The address for a search, or an error that says what is wrong with it. */
export function searchUrl(request) {
	const type = request?.type;
	if (typeof type !== "string" || !Object.hasOwn(BUILDERS, type)) throw new Error("Unknown kind of search.");
	return BUILDERS[type](request);
}

const MEDIA_TYPES = {
	image: new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"]),
	video: new Set(["video/mp4", "video/webm", "video/quicktime"]),
	audio: new Set(["audio/mpeg", "audio/ogg", "audio/wav", "audio/x-wav", "audio/flac", "audio/x-flac", "audio/mp4", "audio/aac", "audio/webm"]),
};

/** The type to give a downloaded file, or null when it isn't what was asked for. */
export function mediaType(kind, contentType) {
	if (!Object.hasOwn(MEDIA_TYPES, kind)) return null;
	const type = String(contentType ?? "").split(";")[0].trim().toLowerCase();
	// Wikimedia names all Ogg files like this. Sound is the only thing taken from them.
	if (kind === "audio" && type === "application/ogg") return "audio/ogg";
	return MEDIA_TYPES[kind].has(type) ? type : null;
}
