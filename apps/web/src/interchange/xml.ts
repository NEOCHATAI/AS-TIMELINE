// A small, safe XML layer. Reading goes through the browser's DOMParser (which
// never fetches anything) or an in-house parser where there is no DOM, and both
// end up as the same plain tree with hard limits on size and depth.

import { ExchangeError } from "./types";

export interface XmlNode {
	name: string;
	attributes: Record<string, string>;
	children: XmlNode[];
	/** Text directly inside this element, not inside its children. */
	text: string;
}

export type XmlParser = (source: string) => XmlNode;

const MAX_DEPTH = 200;
const MAX_NODES = 3_000_000;

const unreadable = (detail: string) =>
	new ExchangeError(`This XML file is damaged and can't be read (${detail}).`);

export function parseXml(source: string): XmlNode {
	// Entities can hide huge or external content; no editor needs them.
	if (/<!ENTITY/i.test(source.slice(0, 200_000))) {
		throw new ExchangeError(
			"This XML file defines its own entities, which isn't allowed here.",
		);
	}
	return typeof DOMParser === "undefined"
		? parsePlainXml(source)
		: parseWithDom(source);
}

function parseWithDom(source: string): XmlNode {
	const parsed = new DOMParser().parseFromString(
		source.replace(/^\uFEFF/, ""),
		"application/xml",
	);
	const problem = parsed.getElementsByTagName("parsererror")[0];
	if (problem || !parsed.documentElement) {
		const line = /line (\d+)/i.exec(problem?.textContent ?? "")?.[1];
		throw unreadable(line ? `line ${line}` : "it isn't valid XML");
	}
	let nodes = 0;
	const convert = (element: Element, depth: number): XmlNode => {
		if (depth > MAX_DEPTH) throw unreadable("it is nested too deeply");
		if (++nodes > MAX_NODES) throw unreadable("it is too large");
		const node: XmlNode = {
			name: element.nodeName,
			attributes: {},
			children: [],
			text: "",
		};
		for (const { name, value } of element.attributes) {
			node.attributes[name] = value;
		}
		for (let child = element.firstChild; child; child = child.nextSibling) {
			if (child.nodeType === 1) {
				node.children.push(convert(child as Element, depth + 1));
			} else if (child.nodeType === 3 || child.nodeType === 4) {
				node.text += child.nodeValue ?? "";
			}
		}
		return node;
	};
	return convert(parsed.documentElement, 0);
}

const NAMED: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

function decodeEntities(text: string): string {
	if (!text.includes("&")) return text;
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
		if (code[0] !== "#") {
			if (!(code in NAMED)) throw unreadable(`unknown entity ${whole}`);
			return NAMED[code];
		}
		const point =
			code[1].toLowerCase() === "x"
				? Number.parseInt(code.slice(2), 16)
				: Number(code.slice(1));
		return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
	});
}

const TOKEN =
	/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Strict enough for what editors write: elements, attributes, text, CDATA. */
export function parsePlainXml(source: string): XmlNode {
	const stack: XmlNode[] = [];
	let root: XmlNode | null = null;
	let position = source.charCodeAt(0) === 0xfeff ? 1 : 0;
	let nodes = 0;

	const addText = (text: string) => {
		const parent = stack.at(-1);
		if (parent) parent.text += decodeEntities(text);
		else if (text.trim()) throw unreadable("text outside the document");
	};

	TOKEN.lastIndex = position;
	for (let match = TOKEN.exec(source); match; match = TOKEN.exec(source)) {
		const between = source.slice(position, match.index);
		if (between.includes("<")) throw unreadable("a broken tag");
		addText(between);
		position = TOKEN.lastIndex;
		const [, cdata, closing, opening, attributes, selfClosing] = match;
		if (cdata !== undefined) {
			const parent = stack.at(-1);
			if (!parent) throw unreadable("text outside the document");
			parent.text += cdata;
		} else if (closing !== undefined) {
			if (stack.pop()?.name !== closing) {
				throw unreadable(`</${closing}> doesn't match`);
			}
		} else if (opening !== undefined) {
			if (++nodes > MAX_NODES) throw unreadable("it is too large");
			if (stack.length > MAX_DEPTH) throw unreadable("it is nested too deeply");
			const node: XmlNode = { name: opening, attributes: {}, children: [], text: "" };
			for (const [, name, double, single] of attributes.matchAll(ATTRIBUTE)) {
				node.attributes[name] = decodeEntities(double ?? single ?? "");
			}
			const parent = stack.at(-1);
			if (parent) parent.children.push(node);
			else if (root) throw unreadable("more than one document");
			else root = node;
			if (!selfClosing) stack.push(node);
		}
	}
	const rest = source.slice(position);
	if (rest.includes("<")) throw unreadable("a broken tag");
	addText(rest);
	if (!root || stack.length > 0) throw unreadable("it ends too early");
	return root;
}

export const childOf = (node: XmlNode | undefined, name: string) =>
	node?.children.find((child) => child.name === name);

export const childrenOf = (node: XmlNode | undefined, name: string) =>
	node?.children.filter((child) => child.name === name) ?? [];

/** Follows a path of child names: at(node, "media", "video"). */
export function at(node: XmlNode | undefined, ...names: string[]) {
	let current = node;
	for (const name of names) current = childOf(current, name);
	return current;
}

export function textAt(node: XmlNode | undefined, ...names: string[]) {
	const text = at(node, ...names)?.text.trim();
	return text ? text : undefined;
}

export function numberAt(node: XmlNode | undefined, ...names: string[]) {
	const text = textAt(node, ...names);
	const value = text === undefined ? Number.NaN : Number(text);
	return Number.isFinite(value) ? value : undefined;
}

export function* walk(node: XmlNode): Generator<XmlNode> {
	yield node;
	for (const child of node.children) yield* walk(child);
}

export type XmlContent = XmlElement | string | number | null | undefined | false;

export interface XmlElement {
	tag: string;
	attributes: Record<string, string | number | undefined>;
	content: XmlContent[];
}

type Attributes = XmlElement["attributes"];

/** Builds an element: el("rate", {}, el("timebase", {}, 30)). */
export const el = (
	tag: string,
	attributes: Attributes = {},
	...content: XmlContent[]
): XmlElement => ({ tag, attributes, content });

// Control characters aren't allowed in XML at all, even escaped.
const cleanText = (text: string) =>
	// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
	text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

const escapeText = (text: string) =>
	cleanText(text)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll("\r", "&#13;");

const escapeAttribute = (text: string) =>
	escapeText(text)
		.replaceAll('"', "&quot;")
		.replaceAll("\n", "&#10;")
		.replaceAll("\t", "&#9;");

function writeElement(element: XmlElement, indent: string, lines: string[]) {
	const attributes = Object.entries(element.attributes)
		.filter(([, value]) => value !== undefined)
		.map(([name, value]) => ` ${name}="${escapeAttribute(String(value))}"`)
		.join("");
	const content = element.content.filter(
		(item): item is XmlElement | string | number =>
			item !== null && item !== undefined && item !== false,
	);
	const open = `${indent}<${element.tag}${attributes}`;
	if (content.length === 0) {
		lines.push(`${open}/>`);
	} else if (content.every((item) => typeof item !== "object")) {
		lines.push(`${open}>${escapeText(content.join(""))}</${element.tag}>`);
	} else {
		lines.push(`${open}>`);
		for (const item of content) {
			if (typeof item === "object") writeElement(item, `${indent}\t`, lines);
		}
		lines.push(`${indent}</${element.tag}>`);
	}
}

export function writeXml({
	doctype,
	root,
}: {
	doctype: string;
	root: XmlElement;
}): string {
	const lines = ['<?xml version="1.0" encoding="UTF-8"?>', `<!DOCTYPE ${doctype}>`];
	writeElement(root, "", lines);
	return `${lines.join("\n")}\n`;
}
