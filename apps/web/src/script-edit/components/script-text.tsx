import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "@/editor/use-editor";
import { mediaTime } from "@/wasm";
import type { ScriptWord } from "../types";
import { findSpoken, formatTime, stepWord, toBlocks, wordsToText } from "../view";
import { MARK, ScriptParagraph, wordId } from "./script-paragraph";

/** From one word to another, in either direction. */
export interface WordSelection {
	anchor: string;
	focus: string;
}

/** After scrolling by hand, the text isn't pulled along for this long. */
const HANDS_OFF_MS = 3000;
const EDGE = 24;

const wordUnder = (target: Element | null) => target?.closest<HTMLElement>("[data-word]")?.dataset.word ?? null;

/** The script as text. Click to go there, drag to select, Delete to cut, double-click to correct. */
export function ScriptText({
	words,
	showCut,
	selection,
	onSelect,
	found,
	currentMatch,
	editing,
	onEdit,
	onSpell,
	onCut,
}: {
	words: readonly ScriptWord[];
	showCut: boolean;
	selection: WordSelection | null;
	onSelect: (selection: WordSelection | null) => void;
	found: ReadonlyArray<readonly [first: number, last: number]>;
	currentMatch: number;
	editing: string | null;
	onEdit: (key: string | null) => void;
	onSpell: (options: { key: string; text: string | null }) => void;
	onCut: () => void;
}) {
	const editor = useEditor();
	const scrollRef = useRef<HTMLDivElement>(null);
	const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
	const blocks = useMemo(() => toBlocks({ words, showCut, opened }), [words, showCut, opened]);
	const places = useMemo(() => new Map(words.map(({ key }, index) => [key, index])), [words]);
	const lastScroll = useFollowPlayback({ words, blocks, scrollRef });

	const range = useMemo(() => {
		const ends = selection && [places.get(selection.anchor), places.get(selection.focus)];
		const [a, b] = ends ?? [];
		return a === undefined || b === undefined ? null : ([Math.min(a, b), Math.max(a, b)] as const);
	}, [selection, places]);

	const marks = useMemo(() => {
		if (!range && found.length === 0) return null;
		const all: string[] = Array.from({ length: words.length }, () => MARK.none);
		for (const [index, [first, last]] of found.entries()) all.fill(index === currentMatch ? MARK.current : MARK.found, first, last + 1);
		if (range) for (let index = range[0]; index <= range[1]; index++) if (!words[index].isCut) all[index] = MARK.selected;
		return all;
	}, [range, found, currentMatch, words]);

	const jumpTo = useCallback(
		(key: string) => {
			const word = words[places.get(key) ?? -1];
			if (word) editor.playback.seek({ time: mediaTime({ ticks: word.start }) });
		},
		[editor, words, places],
	);

	const match = found[currentMatch];
	const matchKey = match && words[match[0]]?.key;
	useEffect(() => {
		if (!matchKey) return;
		lastScroll.current = performance.now();
		document.getElementById(wordId(matchKey))?.scrollIntoView({ block: "center" });
	}, [matchKey, lastScroll]);

	const drag = useDragSelect({ scrollRef, onSelect, selection, onClick: jumpTo, onDoubleClick: onEdit });

	useScriptKeys({
		scrollRef,
		onKey: ({ key, isExtending, isCommand }) => {
			if (isCommand) {
				if (key === "a" && words.length > 0) onSelect({ anchor: words[0].key, focus: words[words.length - 1].key });
				else if (key === "c" && range) void navigator.clipboard.writeText(wordsToText(words.slice(range[0], range[1] + 1).filter(({ isCut }) => !isCut)));
				else return false;
				return true;
			}
			switch (key) {
				// Never on to the clips on the timeline while someone is in the text.
				case "delete":
				case "backspace":
					if (range) onCut();
					return true;
				case "enter":
				case "f2":
					if (selection && range?.[0] === range?.[1]) onEdit(selection.focus);
					return true;
				case "escape":
					if (!selection) return false;
					onSelect(null);
					return true;
				case "arrowleft":
				case "arrowright": {
					const step = key === "arrowright" ? 1 : -1;
					const spoken = findSpoken({ words: words.filter(({ isCut }) => !isCut), time: editor.playback.getCurrentTime() });
					const at = places.get(selection?.focus ?? spoken?.key ?? "");
					const next = at === undefined ? stepWord({ words, from: -1, step: 1 }) : stepWord({ words, from: at, step });
					const word = words[next];
					if (!word) return true;
					onSelect({ anchor: isExtending && selection ? selection.anchor : word.key, focus: word.key });
					if (!isExtending) jumpTo(word.key);
					document.getElementById(wordId(word.key))?.scrollIntoView({ block: "nearest" });
					return true;
				}
				default:
					return false;
			}
		},
	});

	return (
		<div
			ref={scrollRef}
			role="listbox"
			aria-label="Script"
			aria-multiselectable
			aria-activedescendant={selection ? wordId(selection.focus) : undefined}
			tabIndex={0}
			className="focus-visible:ring-primary/30 min-h-0 flex-1 overflow-y-auto px-3.5 pt-1 pb-6 text-[0.84rem] leading-[1.75] outline-none select-none focus-visible:ring-2 focus-visible:ring-inset"
			onWheel={() => {
				lastScroll.current = performance.now();
			}}
			{...drag}
		>
			{blocks.map((block) =>
				block.kind === "cut" ? (
					<button
						key={block.key}
						type="button"
						className="text-muted-foreground hover:text-foreground before:bg-border after:bg-border my-2 flex w-full items-center gap-2 text-[0.68rem] before:h-px before:flex-1 after:h-px after:flex-1"
						title="Show these words"
						onClick={() => setOpened(new Set([...opened, block.key]))}
					>
						{block.count === 0 ? "A part was cut" : `${block.count} words cut`}
					</button>
				) : (
					<div key={block.key} role="group" aria-label={formatTime(block.start)} className="mb-2.5 [contain-intrinsic-size:auto_6rem] [content-visibility:auto]">
						<div className="text-muted-foreground text-[0.65rem] leading-5 tabular-nums" aria-hidden>
							{formatTime(block.start)}
						</div>
						<ScriptParagraph
							words={block.words}
							marks={marks ? block.words.map(({ key }) => marks[places.get(key) ?? -1]).join("") : ""}
							editing={editing !== null && block.words.some(({ key }) => key === editing) ? editing : null}
							onSpell={onSpell}
						/>
					</div>
				),
			)}
		</div>
	);
}

/**
 * Marks the word being spoken and keeps it in view, without drawing the text again.
 * `blocks` is only here because new paragraphs need the mark again.
 */
function useFollowPlayback({ words, blocks, scrollRef }: { words: readonly ScriptWord[]; blocks: unknown; scrollRef: RefObject<HTMLDivElement | null> }): RefObject<number> {
	const editor = useEditor();
	const lastScroll = useRef(Number.NEGATIVE_INFINITY);

	useEffect(() => {
		const { playback } = editor;
		const spoken = words.filter(({ isCut }) => !isCut).toSorted((a, b) => a.start - b.start);
		let marked: { key: string; element: HTMLElement | null } | null = null;

		const follow = (time: number) => {
			const key = findSpoken({ words: spoken, time })?.key;
			if (key === marked?.key) return;
			marked?.element?.removeAttribute("data-now");
			marked = key === undefined ? null : { key, element: document.getElementById(wordId(key)) };
			marked?.element?.setAttribute("data-now", "");
			if (marked?.element && playback.getIsPlaying()) keepInView(marked.element);
		};
		const keepInView = (element: HTMLElement) => {
			const scroller = scrollRef.current;
			if (!scroller || performance.now() - lastScroll.current < HANDS_OFF_MS) return;
			const word = element.getBoundingClientRect();
			const view = scroller.getBoundingClientRect();
			if (word.top >= view.top && word.bottom <= view.bottom - EDGE) return;
			const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			scroller.scrollTo({ top: scroller.scrollTop + word.top - view.top - view.height * 0.25, behavior: isCalm ? "auto" : "smooth" });
		};

		follow(playback.getCurrentTime());
		const stops = [playback.onUpdate(follow), playback.onSeek(follow)];
		return () => {
			marked?.element?.removeAttribute("data-now");
			for (const stop of stops) stop();
		};
	}, [editor, words, blocks, scrollRef]);

	return lastScroll;
}

/** Selecting words with the mouse, also past the edge of what is in view. */
function useDragSelect({
	scrollRef,
	selection,
	onSelect,
	onClick,
	onDoubleClick,
}: {
	scrollRef: RefObject<HTMLDivElement | null>;
	selection: WordSelection | null;
	onSelect: (selection: WordSelection | null) => void;
	onClick: (key: string) => void;
	onDoubleClick: (key: string) => void;
}) {
	const pressed = useRef<{ anchor: string; focus: string; isDragging: boolean; x: number; y: number; frame: number } | null>(null);
	const lastClick = useRef({ key: "", time: 0 });

	const stop = () => {
		if (pressed.current) cancelAnimationFrame(pressed.current.frame);
		pressed.current = null;
	};
	useEffect(() => stop, []);

	/** Runs on every frame while the button is down, as the text can move under a still mouse. */
	const track = () => {
		const drag = pressed.current;
		const scroller = scrollRef.current;
		if (!drag || !scroller) return;
		const view = scroller.getBoundingClientRect();
		const over = drag.y < view.top + EDGE ? drag.y - view.top - EDGE : drag.y > view.bottom - EDGE ? drag.y - view.bottom + EDGE : 0;
		if (over !== 0 && drag.isDragging) scroller.scrollTop += Math.max(-24, Math.min(24, over / 2));
		const inside = Math.max(view.top + 2, Math.min(view.bottom - 2, drag.y));
		const key = wordUnder(document.elementFromPoint(drag.x, inside));
		if (key && key !== drag.focus) {
			drag.focus = key;
			drag.isDragging = true;
			onSelect({ anchor: drag.anchor, focus: key });
		}
		drag.frame = requestAnimationFrame(track);
	};

	return {
		onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.button !== 0 || (event.target as Element).closest("button, input")) return;
			const key = wordUnder(event.target as Element);
			if (!key) {
				onSelect(null);
				return;
			}
			// Touch scrolls by dragging, so there it is one word at a time.
			if (event.pointerType !== "touch") event.currentTarget.setPointerCapture(event.pointerId);
			const anchor = event.shiftKey && selection ? selection.anchor : key;
			stop();
			pressed.current = { anchor, focus: key, isDragging: anchor !== key, x: event.clientX, y: event.clientY, frame: 0 };
			if (event.pointerType !== "touch") pressed.current.frame = requestAnimationFrame(track);
			onSelect({ anchor, focus: key });
		},
		onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
			if (!pressed.current) return;
			pressed.current.x = event.clientX;
			pressed.current.y = event.clientY;
		},
		onPointerUp: () => {
			const drag = pressed.current;
			stop();
			if (!drag || drag.isDragging) return;
			const isDouble = lastClick.current.key === drag.focus && performance.now() - lastClick.current.time < 400;
			lastClick.current = { key: drag.focus, time: performance.now() };
			if (isDouble) onDoubleClick(drag.focus);
			else onClick(drag.focus);
		},
		onPointerCancel: stop,
	};
}

/** Keys for the text, before the editor's own shortcuts see them. */
function useScriptKeys({ scrollRef, onKey }: { scrollRef: RefObject<HTMLDivElement | null>; onKey: (options: { key: string; isExtending: boolean; isCommand: boolean }) => boolean }) {
	const latest = useRef(onKey);
	useEffect(() => {
		latest.current = onKey;
	});
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (document.activeElement !== scrollRef.current || event.altKey) return;
			const isUsed = latest.current({ key: event.key.toLowerCase(), isExtending: event.shiftKey, isCommand: event.ctrlKey || event.metaKey });
			if (!isUsed) return;
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		window.addEventListener("keydown", handleKeyDown, { capture: true });
		return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
	}, [scrollRef]);
}
