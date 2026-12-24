// Reads a font file's own family name and weight, so a family's files end up
// together under the name its designer gave it.

export interface FontFacts {
	family: string;
	weight: number;
	isItalic: boolean;
	/** Weight range of a variable font. */
	weights?: [number, number];
}

const WORD_WEIGHTS: Array<[RegExp, number]> = [
	[/thin|hairline/i, 100],
	[/(extra|ultra)[ -]?light/i, 200],
	[/semi[ -]?bold|demi/i, 600],
	[/(extra|ultra)[ -]?bold/i, 800],
	[/light/i, 300],
	[/medium/i, 500],
	[/black|heavy/i, 900],
	[/bold/i, 700],
];

/** From the file name, for compressed fonts that can't be read here. */
export function factsFromName(fileName: string): FontFacts {
	const stem = fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
	const [name, ...rest] = stem.split("-");
	const style = rest.join(" ");
	return {
		family: (name || stem).replace(/([a-z])([A-Z])/g, "$1 $2").slice(0, 80) || "Imported font",
		weight: WORD_WEIGHTS.find(([pattern]) => pattern.test(style))?.[1] ?? 400,
		isItalic: /italic|oblique/i.test(style),
	};
}

function readName({ view, table, wanted }: { view: DataView; table: number; wanted: readonly number[] }): string | undefined {
	const count = view.getUint16(table + 2);
	const strings = table + view.getUint16(table + 4);
	const found = new Map<number, string>();
	for (let index = 0; index < count; index++) {
		const record = table + 6 + index * 12;
		const platform = view.getUint16(record);
		const language = view.getUint16(record + 4);
		const id = view.getUint16(record + 6);
		if (!wanted.includes(id)) continue;
		const isUnicode = platform === 3 || platform === 0;
		// English first; anything else only when there is no English.
		if (found.has(id) && !(platform === 3 && language === 0x409)) continue;
		const length = view.getUint16(record + 8);
		const start = strings + view.getUint16(record + 10);
		const bytes = new Uint8Array(view.buffer, view.byteOffset + start, length);
		found.set(id, new TextDecoder(isUnicode ? "utf-16be" : "latin1").decode(bytes).replace(/\0/g, "").trim());
	}
	return wanted.map((id) => found.get(id)).find((name) => name);
}

export function readFontFacts({ bytes, fileName }: { bytes: ArrayBuffer; fileName: string }): FontFacts {
	const guess = factsFromName(fileName);
	try {
		const view = new DataView(bytes);
		const magic = view.getUint32(0);
		if (magic !== 0x00010000 && magic !== 0x4f54544f && magic !== 0x74727565) return guess;
		const tables = new Map<string, number>();
		for (let index = 0; index < view.getUint16(4); index++) {
			const record = 12 + index * 16;
			const tag = String.fromCharCode(view.getUint8(record), view.getUint8(record + 1), view.getUint8(record + 2), view.getUint8(record + 3));
			tables.set(tag, view.getUint32(record + 8));
		}
		const name = tables.get("name");
		const os2 = tables.get("OS/2");
		const fvar = tables.get("fvar");
		const family = name === undefined ? undefined : readName({ view, table: name, wanted: [16, 1] });
		const weight = os2 === undefined ? guess.weight : view.getUint16(os2 + 4);
		const isItalic = os2 === undefined ? guess.isItalic : (view.getUint16(os2 + 62) & 1) === 1;
		return {
			family: family?.slice(0, 80) || guess.family,
			weight: weight >= 1 && weight <= 1000 ? weight : guess.weight,
			isItalic,
			weights: fvar === undefined ? undefined : readWeightAxis({ view, table: fvar }),
		};
	} catch {
		return guess;
	}
}

function readWeightAxis({ view, table }: { view: DataView; table: number }): [number, number] | undefined {
	const axes = table + view.getUint16(table + 4);
	const count = view.getUint16(table + 8);
	const size = view.getUint16(table + 10);
	for (let index = 0; index < count; index++) {
		const axis = axes + index * size;
		if (view.getUint32(axis) !== 0x77676874) continue; // "wght"
		return [Math.max(1, Math.round(view.getInt32(axis + 4) / 65536)), Math.min(1000, Math.round(view.getInt32(axis + 12) / 65536))];
	}
	return undefined;
}
