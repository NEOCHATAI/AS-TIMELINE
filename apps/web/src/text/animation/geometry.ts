// The still picture broken into movable pieces, in pixels from the text's anchor.

import type { TextCluster } from "../clusters";
import { aroundPoint, IDENTITY, transformPoint, type Matrix } from "./matrix";

export interface TextLineGeometry {
	clusters: TextCluster[];
	/** Where the line's first letter starts. */
	left: number;
	width: number;
	/** Middle of the line. */
	y: number;
}

export interface TextGeometry {
	lines: TextLineGeometry[];
	/** Font size in pixels. */
	em: number;
	lineHeight: number;
	block: { left: number; top: number; width: number; height: number };
	align: "left" | "center" | "right";
	/** Degrees the text bends around: 0 is straight, positive arches up. */
	curve: number;
}

export interface Piece {
	text: string;
	/** Where to start drawing, on the line's middle. */
	x: number;
	y: number;
	width: number;
	line: number;
	word: number;
	/** Counts visible letters only. A space shares the number of the letter before it. */
	char: number;
	/** Position within the line, spaces included. */
	slot: number;
	slots: number;
	isSpace: boolean;
	/** Puts a straight piece on the curve. */
	bend: Matrix;
}

/** Bends a point on a straight line of text onto its arc. */
function bendAt({ geometry, x, y }: { geometry: TextGeometry; x: number; y: number }): Matrix {
	const { curve, block } = geometry;
	const degrees = Math.max(-360, Math.min(360, curve));
	if (Math.abs(degrees) < 0.5 || block.width <= 0) return IDENTITY;
	const total = (degrees * Math.PI) / 180;
	const radius = block.width / total;
	const middle = block.left + block.width / 2;
	const center = block.top + block.height / 2;
	const lineRadius = radius - (y - center);
	// Lines nearer the circle's middle are shorter, so keep the letters' own spacing.
	const angle = (x - middle) / (Math.abs(lineRadius) < 1 ? radius : lineRadius);
	// Centres the arc's height on the text's anchor instead of its top.
	const sag = (radius * (1 - Math.cos(Math.min(Math.PI, Math.abs(total) / 2)))) / 2;
	const toX = middle + Math.sin(angle) * lineRadius;
	const toY = center + radius - Math.cos(angle) * lineRadius - sag;
	return aroundPoint({ dx: toX - x, dy: toY - y, rotate: (angle * 180) / Math.PI, x, y });
}

/** `unit` says how finely to cut. A curve always needs single letters. */
export function buildPieces({
	geometry,
	unit,
}: {
	geometry: TextGeometry;
	unit: "char" | "word" | "line";
}): { pieces: Piece[]; counts: { char: number; word: number; line: number } } {
	const pieces: Piece[] = [];
	let char = -1;
	let wordOffset = 0;
	const fine = geometry.curve !== 0 && Math.abs(geometry.curve) >= 0.5 ? "char" : unit;

	geometry.lines.forEach((line, lineIndex) => {
		const slots = line.clusters.length;
		const add = ({ text, x, width, word, slot, isSpace }: { text: string; x: number; width: number; word: number; slot: number; isSpace: boolean }) => {
			const penX = line.left + x;
			pieces.push({
				text,
				x: penX,
				y: line.y,
				width,
				line: lineIndex,
				word: wordOffset + word,
				char: Math.max(0, char),
				slot,
				slots,
				isSpace,
				bend: bendAt({ geometry, x: penX + width / 2, y: line.y }),
			});
		};

		if (fine === "line" && slots > 0) {
			char += line.clusters.filter((cluster) => !cluster.isSpace).length;
			add({ text: line.clusters.map(({ text }) => text).join(""), x: 0, width: line.width, word: 0, slot: 0, isSpace: false });
		} else {
			for (let slot = 0; slot < slots; ) {
				const first = line.clusters[slot];
				let last = slot;
				if (fine === "word" && !first.isSpace) {
					while (last + 1 < slots && line.clusters[last + 1].word === first.word && !line.clusters[last + 1].isSpace) last++;
				}
				const group = line.clusters.slice(slot, last + 1);
				if (!first.isSpace) char += group.length;
				const left = Math.min(...group.map(({ x }) => x));
				const right = Math.max(...group.map(({ x, width }) => x + width));
				add({ text: group.map(({ text }) => text).join(""), x: left, width: right - left, word: first.word, slot, isSpace: first.isSpace });
				slot = last + 1;
			}
		}
		const lastWord = line.clusters.at(-1)?.word;
		wordOffset += lastWord === undefined ? 0 : lastWord + 1;
	});

	return {
		pieces,
		counts: { char: Math.max(1, char + 1), word: Math.max(1, wordOffset), line: Math.max(1, geometry.lines.length) },
	};
}

/** The box around every piece where it rests, bent or not. */
export function restingBounds({ pieces, geometry }: { pieces: Piece[]; geometry: TextGeometry }): {
	left: number;
	top: number;
	right: number;
	bottom: number;
} {
	const half = geometry.lineHeight / 2;
	const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
	for (const { x, y, width, bend } of pieces) {
		for (const [cornerX, cornerY] of [
			[x, y - half],
			[x + width, y - half],
			[x, y + half],
			[x + width, y + half],
		]) {
			const point = transformPoint({ matrix: bend, x: cornerX, y: cornerY });
			bounds.left = Math.min(bounds.left, point.x);
			bounds.right = Math.max(bounds.right, point.x);
			bounds.top = Math.min(bounds.top, point.y);
			bounds.bottom = Math.max(bounds.bottom, point.y);
		}
	}
	return Number.isFinite(bounds.left) ? bounds : { left: 0, top: 0, right: 0, bottom: 0 };
}
