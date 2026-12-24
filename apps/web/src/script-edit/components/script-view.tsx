"use client";

import { ChevronDown, ChevronUp, MoreHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { TICKS_PER_SECOND } from "@/wasm";
import { correctWord, cutWords, ticksPerFrameOf } from "../actions";
import { cutsFor } from "../cuts";
import { playStretch } from "../play-stretch";
import { startListening, useListening, useScriptSettings } from "../store";
import { searchWords, toSearchable } from "../view";
import { FillerList } from "./filler-list";
import { ScriptText, type WordSelection } from "./script-text";
import { ListeningStatus, Notice, StartListening } from "./start-listening";
import { type Script, useScript } from "./use-script";

type Page = "text" | "fillers";

const PAGES: ReadonlyArray<{ value: Page; label: string }> = [
	{ value: "text", label: "Text" },
	{ value: "fillers", label: "Filler words" },
];

const NOTHING_FOUND: Array<[number, number]> = [];

/** What is said in the video, as text that can be edited: words that go, go from the video too. */
export function ScriptView() {
	const script = useScript();
	const [page, setPage] = useState<Page>("text");
	const [isRedoing, setIsRedoing] = useState(false);
	const showCut = useScriptSettings((settings) => settings.showCut);
	const isListening = useListening(({ progress }) => progress !== null);
	const hasWords = script.words.length > 0;

	return (
		<PanelView
			title="Script"
			scrollClassName="flex flex-col overflow-hidden"
			contentClassName="flex min-h-0 flex-1 flex-col px-0 pb-0"
			actions={
				hasWords && (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="ghost" size="icon" aria-label="Script options">
								<MoreHorizontal className="size-4" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuCheckboxItem checked={showCut} onCheckedChange={(isOn) => useScriptSettings.setState({ showCut: isOn })}>
								Show cut words
							</DropdownMenuCheckboxItem>
							<DropdownMenuItem disabled={isListening} onClick={() => setIsRedoing(true)}>
								Listen again
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				)
			}
		>
			{hasWords && !isRedoing && (
				<div className="px-3 pb-2.5">
					<Segmented label="Text or filler words" value={page} items={PAGES} onChange={setPage} />
				</div>
			)}
			{isRedoing ? (
				<StartListening isAgain onClose={() => setIsRedoing(false)} />
			) : (
				<>
					<ListeningStatus isUnheard={script.isUnheard && (hasWords || script.isStarted)} />
					{!hasWords && <Empty script={script} isListening={isListening} />}
					{hasWords && page === "text" && <TextPage script={script} showCut={showCut} />}
					{hasWords && page === "fillers" && <FillerList script={script} />}
				</>
			)}
		</PanelView>
	);
}

function Empty({ script, isListening }: { script: Script; isListening: boolean }) {
	const editor = useEditor();
	const hasSound = script.isUnheard || script.isStarted;
	if (isListening) return null;
	if (!hasSound) return <p className="text-muted-foreground px-6 py-10 text-center text-xs leading-relaxed">Add a clip with someone talking to the timeline. Its words then come here.</p>;
	if (script.isUnheard) return <StartListening isAgain={false} />;
	return (
		<Notice action="Listen again" onAction={() => void startListening({ editor, withMusic: true })}>
			No words were heard.
		</Notice>
	);
}

function TextPage({ script: { words }, showCut }: { script: Script; showCut: boolean }) {
	const editor = useEditor();
	const pageRef = useRef<HTMLDivElement>(null);
	const [selection, setSelection] = useState<WordSelection | null>(null);
	const [editing, setEditing] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [match, setMatch] = useState(0);
	const isSearching = query.trim() !== "";
	const searchable = useMemo(() => (isSearching ? toSearchable(words) : null), [words, isSearching]);
	const found = useMemo(() => (searchable ? searchWords({ script: searchable, query }) : NOTHING_FOUND), [searchable, query]);
	const currentMatch = found.length === 0 ? -1 : match % found.length;

	const selected = useMemo(() => {
		if (!selection) return [];
		const [a, b] = [selection.anchor, selection.focus].map((end) => words.findIndex(({ key }) => key === end));
		return a < 0 || b < 0 ? [] : words.slice(Math.min(a, b), Math.max(a, b) + 1).filter(({ isCut }) => !isCut);
	}, [words, selection]);

	// Once someone turns to another part of the editor, Delete belongs to that part.
	useEffect(() => {
		if (!selection) return;
		const handlePointerDown = ({ target }: PointerEvent) => {
			if (target instanceof Node && !pageRef.current?.contains(target)) setSelection(null);
		};
		window.addEventListener("pointerdown", handlePointerDown, { capture: true });
		return () => window.removeEventListener("pointerdown", handlePointerDown, { capture: true });
	}, [selection]);

	const attempt = (run: () => void) => {
		try {
			run();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That didn't work.");
		}
	};
	const cut = () =>
		attempt(() => {
			if (selected.length === 0) return;
			cutWords({ editor, keys: selected.map(({ key }) => key) });
			setSelection(null);
		});
	const spell = useCallback(
		({ key, text }: { key: string; text: string | null }) => {
			setEditing(null);
			if (!text?.trim()) return;
			try {
				correctWord({ editor, key, text });
			} catch (error) {
				toast.error(error instanceof Error ? error.message : "That didn't work.");
			}
		},
		[editor],
	);
	const goToMatch = (step: number) => {
		if (found.length === 0) return;
		const next = (currentMatch + step + found.length) % found.length;
		const [first, last] = found[next];
		setMatch(next);
		setSelection({ anchor: words[first].key, focus: words[last].key });
	};

	return (
		<div ref={pageRef} className="flex min-h-0 flex-1 flex-col">
			<div role="search" className="flex items-center gap-1 px-3 pb-2">
				<Input
					size="sm"
					value={query}
					maxLength={200}
					placeholder="Find words"
					aria-label="Find words in the script"
					containerClassName="min-w-0 flex-1"
					showClearIcon
					onClear={() => setQuery("")}
					onChange={(event) => {
						setQuery(event.target.value);
						setMatch(0);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") goToMatch(event.shiftKey ? -1 : selection ? 1 : 0);
					}}
				/>
				{isSearching && (
					<>
						<span className="text-muted-foreground shrink-0 px-1 text-[0.7rem] tabular-nums" role="status">
							{found.length === 0 ? "None" : `${currentMatch + 1} of ${found.length}`}
						</span>
						<Button variant="ghost" size="icon" className="size-6" aria-label="Previous match" disabled={found.length === 0} onClick={() => goToMatch(-1)}>
							<ChevronUp className="size-3.5" />
						</Button>
						<Button variant="ghost" size="icon" className="size-6" aria-label="Next match" disabled={found.length === 0} onClick={() => goToMatch(1)}>
							<ChevronDown className="size-3.5" />
						</Button>
					</>
				)}
			</div>
			<ScriptText
				words={words}
				showCut={showCut}
				selection={selection}
				onSelect={setSelection}
				found={found}
				currentMatch={currentMatch}
				editing={editing}
				onEdit={setEditing}
				onSpell={spell}
				onCut={cut}
			/>
			<div className="flex h-11 shrink-0 items-center gap-1 border-t px-3">
				{selected.length === 0 ? (
					<p className="text-muted-foreground text-[0.7rem]">Drag over words and press Delete to cut them.</p>
				) : (
					<>
						<span className="text-muted-foreground min-w-0 flex-1 truncate text-xs tabular-nums">{describe({ words, selected, ticksPerFrame: ticksPerFrameOf({ editor }) })}</span>
						<Button variant="ghost" size="sm" className="text-xs" onClick={() => playStretch({ editor, start: selected[0].start, end: selected[selected.length - 1].end })}>
							Listen
						</Button>
						{selected.length === 1 && selected[0].text && (
							<Button variant="ghost" size="sm" className="text-xs" title="Change the spelling. The video stays as it is." onClick={() => setEditing(selected[0].key)}>
								Correct
							</Button>
						)}
						<Button size="sm" className="text-xs" title="Cut from the video" onClick={cut}>
							Cut
						</Button>
					</>
				)}
			</div>
		</div>
	);
}

function describe({ words, selected, ticksPerFrame }: { words: Script["words"]; selected: Script["words"]; ticksPerFrame: number }): string {
	const cuts = cutsFor({ words, keys: new Set(selected.map(({ key }) => key)), ticksPerFrame });
	const seconds = cuts.reduce((sum, { start, end }) => sum + end - start, 0) / TICKS_PER_SECOND;
	return `${selected.length === 1 ? "1 word" : `${selected.length} words`}, ${seconds.toFixed(1)} s`;
}
