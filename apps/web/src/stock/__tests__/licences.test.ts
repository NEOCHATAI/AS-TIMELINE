import { describe, expect, test } from "bun:test";
import { commonsLicence, mayOffer, needsCredit, openverseLicence } from "../licences";

describe("licences", () => {
	test("only free ones that allow changes and commercial use are known", () => {
		for (const code of ["by-nc", "by-nd", "by-nc-sa", "by-nc-nd", "sampling+", "nc-sampling+", "", undefined, null, 4, "BY"]) {
			expect(openverseLicence({ code, version: "4.0" })).toBeNull();
		}
		for (const code of ["cc-by-nc-4.0", "cc-by-nd-4.0", "cc-by-nc-sa-3.0", "gfdl", "fal", "gpl", "cc-by", "cc-by-9.9", "attribution", "cc-by-4.0-<b>", undefined, {}]) {
			expect(commonsLicence({ code })).toBeNull();
		}
	});

	test("the name and the address of the licence are right", () => {
		expect(openverseLicence({ code: "by", version: "2.0" })).toEqual({ id: "by", name: "CC BY 2.0", url: "https://creativecommons.org/licenses/by/2.0/" });
		expect(openverseLicence({ code: "by", version: null })).toBeNull();
		expect(openverseLicence({ code: "cc0", version: "1.0" })?.id).toBe("cc0");
		expect(openverseLicence({ code: "pdm", version: "1.0" })?.name).toBe("Public domain");
		expect(commonsLicence({ code: "cc-by-2.0-fr" })).toEqual({ id: "by", name: "CC BY 2.0 FR", url: "https://creativecommons.org/licenses/by/2.0/fr/" });
		expect(commonsLicence({ code: "CC-BY-SA-4.0" })).toEqual({ id: "by-sa", name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" });
		expect(commonsLicence({ code: "cc-by-sa-4.0,3.0,2.5,2.0,1.0" })?.name).toBe("CC BY-SA 4.0");
		expect(commonsLicence({ code: "pd" })?.id).toBe("pd");
	});

	test("share-alike is only offered on request, and credit is asked for where the licence does", () => {
		const shareAlike = commonsLicence({ code: "cc-by-sa-3.0" });
		const attribution = commonsLicence({ code: "cc-by-3.0" });
		if (!shareAlike || !attribution) throw new Error("not read");
		expect(mayOffer({ licence: shareAlike, withShareAlike: false })).toBe(false);
		expect(mayOffer({ licence: shareAlike, withShareAlike: true })).toBe(true);
		expect(mayOffer({ licence: attribution, withShareAlike: false })).toBe(true);
		expect(needsCredit(attribution)).toBe(true);
		expect(needsCredit({ id: "cc0", name: "CC0" })).toBe(false);
	});
});
