import { expect, test } from "bun:test";

const { registerDefaultGraphics } = await import("@/graphics/definitions");
const { wrapText } = await import("@/text/wrap");
const { layoutTitle } = await import("../layout");
const { TITLE_TEMPLATES } = await import("../templates");
import type { MeasureText } from "../layout";
import type { Item } from "../spec";

registerDefaultGraphics();

const CANVASES = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 640, height: 360 }];

/** Letters about as wide as real ones, wrapped as the app does it. */
const linesOf = ({ params, canvas }: Parameters<MeasureText>[0]): { lines: string[]; size: number; width: (text: string) => number } => {
	const size = (Number(params.fontSize) * canvas.height) / 90;
	const width = (text: string) => text.length * (size * 0.62 + Number(params.letterSpacing ?? 0));
	return { lines: wrapText({ text: String(params.content), maxWidth: Number(params["textBox.width"] ?? 0), measure: width }), size, width };
};
const measure: MeasureText = (query) => {
	const { lines, size, width } = linesOf(query);
	return { width: Math.max(...lines.map(width)), lines: lines.length, up: size * 0.35, down: size * 0.35 };
};

const namesIn = (item: Item): string[] => (item.kind === "text" ? [item.name] : item.kind === "stack" ? item.children.flatMap(namesIn) : []);
const withWords = (item: Item, name: string, words: string): Item => {
	if (item.kind === "text") return item.name === name ? { ...item, text: words } : item;
	return item.kind === "stack" ? { ...item, children: item.children.map((child) => withWords(child, name, words)) } : item;
};

test.each(["Somewhere new", "Extraordinary weekend adventures", "A Donaudampfschifffahrt"])("a title never splits a word: %s", (words) => {
	const broken: string[] = [];
	for (const template of TITLE_TEMPLATES) {
		for (const name of template.layers.flatMap(({ item }) => namesIn(item))) {
			const changed = { ...template, layers: template.layers.map((layer) => ({ ...layer, item: withWords(layer.item, name, words) })) };
			for (const canvas of CANVASES) {
				for (const { type, params } of layoutTitle({ template: changed, canvas, measure })) {
					if (type !== "text" || params.content !== words) continue;
					const whole = new Set(words.split(" "));
					const split = linesOf({ params, canvas }).lines.flatMap((line) => line.split(" ")).filter((word) => word && !whole.has(word));
					if (split.length > 0) broken.push(`${name} of ${template.id} on ${canvas.width}: ${split.join(" ")}`);
				}
			}
		}
	}
	expect(broken).toEqual([]);
});
