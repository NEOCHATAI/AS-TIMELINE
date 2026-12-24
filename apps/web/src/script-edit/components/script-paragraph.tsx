import { memo, useEffect, useRef } from "react";
import { cn } from "@/utils/ui";
import type { ScriptWord } from "../types";
import { hasSpaceBetween } from "../view";

/** How a word is marked: one letter for each word of a paragraph. */
export const MARK = { none: ".", selected: "s", found: "f", current: "c" } as const;

export const wordId = (key: string) => `script-${key}`;

// The word being spoken gets `data-now` from outside React, up to ten times a second.
const WORD = cn(
	"cursor-pointer rounded-[4px] py-0.5 whitespace-pre-wrap",
	"data-now:shadow-[inset_0_0_0_100px_color-mix(in_oklab,var(--primary)_26%,transparent)]",
	"data-cut:text-muted-foreground data-cut:line-through data-cut:opacity-60",
);

interface ParagraphProps {
	words: readonly ScriptWord[];
	/** A letter of MARK for each word, or nothing when none is marked. */
	marks: string;
	/** The word whose spelling is being changed. */
	editing: string | null;
	onSpell: (options: { key: string; text: string | null }) => void;
}

/** Drawn again only when its own words or marks change, not for every cut elsewhere. */
export const ScriptParagraph = memo(function ScriptParagraph({ words, marks, editing, onSpell }: ParagraphProps) {
	return words.map(({ key, text, isCut }, index) => {
		if (key === editing) return <SpellInput key={key} text={text} onDone={(spelled) => onSpell({ key, text: spelled })} />;
		const next = words[index + 1];
		const mark = marks[index];
		return (
			<span
				key={key}
				id={wordId(key)}
				role="option"
				aria-selected={mark === MARK.selected}
				aria-label={text ? (isCut ? `${text}, cut` : undefined) : "A sound without a word"}
				title={text ? undefined : "A sound without a word, often an um"}
				data-word={key}
				data-cut={isCut || undefined}
				className={cn(
					WORD,
					!text && "text-muted-foreground italic",
					mark === MARK.found && "bg-caution/25",
					mark === MARK.current && "bg-caution/60",
					mark === MARK.selected && "bg-primary text-primary-foreground",
				)}
			>
				{text || "um?"}
				{next && hasSpaceBetween({ before: text, after: next.text }) && " "}
			</span>
		);
	});
}, isSame);

function isSame(before: ParagraphProps, after: ParagraphProps): boolean {
	return (
		before.marks === after.marks &&
		before.editing === after.editing &&
		before.onSpell === after.onSpell &&
		before.words.length === after.words.length &&
		before.words.every(({ key, text, isCut }, index) => {
			const other = after.words[index];
			return other.key === key && other.text === text && other.isCut === isCut;
		})
	);
}

/** Enter keeps the new spelling, Escape the old one. */
function SpellInput({ text, onDone }: { text: string; onDone: (text: string | null) => void }) {
	const ref = useRef<HTMLInputElement>(null);
	const isDone = useRef(false);

	const finish = ({ spelled, isStaying }: { spelled: string | null; isStaying: boolean }) => {
		if (isDone.current) return;
		isDone.current = true;
		onDone(spelled);
		// Back to the text, so the keys go on working there.
		if (isStaying) ref.current?.closest<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
	};
	const latest = useRef(finish);
	useEffect(() => {
		latest.current = finish;
	});

	useEffect(() => {
		ref.current?.focus();
		ref.current?.select();
		// Before the editor's own shortcuts, which take Escape to leave a text field.
		const cancel = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.target !== ref.current) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			latest.current({ spelled: null, isStaying: true });
		};
		window.addEventListener("keydown", cancel, { capture: true });
		return () => window.removeEventListener("keydown", cancel, { capture: true });
	}, []);

	return (
		<input
			ref={ref}
			defaultValue={text}
			maxLength={200}
			aria-label={`Correct the word ${text}`}
			className="bg-input ring-primary/50 mr-1 inline-block field-sizing-content rounded-[4px] px-1 ring-2 outline-none select-text"
			onBlur={(event) => finish({ spelled: event.target.value, isStaying: false })}
			onKeyDown={(event) => {
				if (event.key === "Enter") finish({ spelled: event.currentTarget.value, isStaying: true });
			}}
		/>
	);
}
