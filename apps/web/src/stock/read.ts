// Reads answers from other people's servers. Nothing in them is taken for granted.

export type Fields = Record<string, unknown>;

export const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

export const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

export const listOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);

export const positive = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Names and titles can come with markup. Only the words are kept, on one line. */
export function plainText({ value, maxLength = 140 }: { value: unknown; maxLength?: number }): string {
	if (typeof value !== "string") return "";
	const text = value
		.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, " ")
		.replace(/<[^>]*>/g, " ")
		.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{1,8}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
			if (name) return NAMED[name.toLowerCase()] ?? whole;
			const code = decimal ? Number(decimal) : Number.parseInt(hex ?? "", 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
		})
		.replace(/[\p{Cc}\s]+/gu, " ")
		.trim();
	return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

/** An https address, or null. Some services still write http for hosts that have both. */
export function httpsUrl(value: unknown): string | null {
	if (typeof value !== "string" || !URL.canParse(value)) return null;
	const url = new URL(value);
	if (url.protocol === "http:") url.protocol = "https:";
	return url.protocol === "https:" ? url.href : null;
}
