// Which licences may be offered. Anything that isn't recognised is left out, so
// a new or odd licence can never slip in as free.

export type LicenceId = "cc0" | "pd" | "by" | "by-sa";

export interface Licence {
	id: LicenceId;
	/** "CC BY 4.0" */
	name: string;
	url?: string;
}

const VERSION = /^[1-4]\.[015]$/;
/** Countries had their own versions of the older licences: "fr", "igo". */
const PORT = /^[a-z]{2,4}$/;

const CC0: Licence = { id: "cc0", name: "CC0", url: "https://creativecommons.org/publicdomain/zero/1.0/" };
const PUBLIC_DOMAIN: Licence = { id: "pd", name: "Public domain" };

function attribution({ id, version, port }: { id: "by" | "by-sa"; version: string; port?: string }): Licence | null {
	if (!VERSION.test(version) || (port !== undefined && !PORT.test(port))) return null;
	const label = id === "by" ? "CC BY" : "CC BY-SA";
	return {
		id,
		name: `${label} ${version}${port ? ` ${port.toUpperCase()}` : ""}`,
		url: `https://creativecommons.org/licenses/${id}/${version}/${port ? `${port}/` : ""}`,
	};
}

/** Openverse names a licence and its version apart: "by" and "2.0". */
export function openverseLicence({ code, version }: { code: unknown; version: unknown }): Licence | null {
	if (code === "cc0") return CC0;
	if (code === "pdm") return { ...PUBLIC_DOMAIN, url: "https://creativecommons.org/publicdomain/mark/1.0/" };
	if (code !== "by" && code !== "by-sa") return null;
	return attribution({ id: code, version: typeof version === "string" ? version : "" });
}

/** Wikimedia Commons has one word for it: "cc-by-sa-3.0", "cc-by-2.0-fr", "pd". */
export function commonsLicence({ code }: { code: unknown }): Licence | null {
	if (typeof code !== "string") return null;
	const word = code.trim().toLowerCase();
	if (word === "cc0") return CC0;
	if (word === "pd") return PUBLIC_DOMAIN;
	// Some files list several versions: "cc-by-sa-4.0,3.0". Any of them may be used.
	const match = /^cc-(by|by-sa)-(\d\.\d)(?:-([a-z]+))?(?:,[\d.,]+)?$/.exec(word);
	if (!match) return null;
	return attribution({ id: match[1] === "by" ? "by" : "by-sa", version: match[2], port: match[3] });
}

/** NASA's own pictures and films have no copyright in the United States. */
export const NASA_LICENCE: Licence = { ...PUBLIC_DOMAIN, url: "https://www.nasa.gov/nasa-brand-center/images-and-media/" };

export const needsCredit = ({ id }: Licence) => id === "by" || id === "by-sa";

/** Share-alike asks for the finished video to have the same licence, so it is only shown on request. */
export function mayOffer({ licence, withShareAlike }: { licence: Licence; withShareAlike: boolean }): boolean {
	return licence.id !== "by-sa" || withShareAlike;
}
