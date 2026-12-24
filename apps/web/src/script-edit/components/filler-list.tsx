import { Play } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import { cutFillers } from "../actions";
import { type Filler, findFillers } from "../fillers";
import { playStretch } from "../play-stretch";
import { formatTime } from "../view";
import type { Script } from "./use-script";

/** Every um, stutter and repeated word, with a tick for the ones to cut. */
export function FillerList({ script: { words, languageOf } }: { script: Script }) {
	const editor = useEditor();
	const [withPhrases, setWithPhrases] = useState(false);
	/** Only what differs from the start: sure ones ticked, doubtful ones not. */
	const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(() => new Map());
	const fillers = useMemo(() => findFillers({ words, language: languageOf, withPhrases }), [words, languageOf, withPhrases]);

	const isTicked = ({ id, isMaybe, kind }: Filler) => changed.get(id) ?? (!isMaybe && kind !== "phrase");
	const ticked = fillers.filter(isTicked);
	const tickAll = (isOn: boolean) => setChanged(new Map(fillers.map(({ id }) => [id, isOn])));

	const cut = () => {
		try {
			const { fillers: count, seconds } = cutFillers({ editor, ids: ticked.map(({ id }) => id), withPhrases });
			toast.success(`Cut ${count} ${count === 1 ? "filler" : "fillers"}. The video is ${seconds.toFixed(1)} s shorter.`);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That didn't work.");
		}
	};

	return (
		<>
			<div className="flex flex-col gap-2 px-3.5 pb-2">
				<label className="flex cursor-pointer items-center justify-between gap-3 text-xs">
					Also find “you know”, “like” and “I mean”
					<Switch checked={withPhrases} onCheckedChange={setWithPhrases} />
				</label>
				{fillers.length > 0 && (
					<label className="text-muted-foreground flex w-fit cursor-pointer items-center gap-2.5 text-xs">
						<Checkbox
							checked={ticked.length === fillers.length ? true : ticked.length > 0 ? "indeterminate" : false}
							onCheckedChange={(isOn) => tickAll(isOn === true)}
						/>
						All {fillers.length}
					</label>
				)}
			</div>
			<ul className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-4" aria-label="Filler words">
				{fillers.map((filler) => (
					<FillerRow
						key={filler.id}
						filler={filler}
						isTicked={isTicked(filler)}
						onTick={(isOn) => setChanged(new Map([...changed, [filler.id, isOn]]))}
						onListen={() => playStretch({ editor, start: filler.start, end: filler.end })}
					/>
				))}
				{fillers.length === 0 && <li className="text-muted-foreground py-8 text-center text-xs">No filler words found.</li>}
			</ul>
			<div className="border-t px-3 py-2.5">
				<Button className="w-full" disabled={ticked.length === 0} onClick={cut}>
					{ticked.length === 0 ? "Tick the ones to cut" : `Cut ${ticked.length} from the video`}
				</Button>
			</div>
		</>
	);
}

function FillerRow({ filler, isTicked, onTick, onListen }: { filler: Filler; isTicked: boolean; onTick: (isOn: boolean) => void; onListen: () => void }) {
	const { text, before, after, isMaybe, start, kind } = filler;
	return (
		<li className="flex items-start gap-2 border-b border-dashed py-2 text-xs [contain-intrinsic-size:auto_3rem] [content-visibility:auto] last:border-b-0">
			<label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
				<Checkbox className="mt-0.5" checked={isTicked} onCheckedChange={(isOn) => onTick(isOn === true)} />
				<span className="min-w-0 leading-relaxed">
					<span className="text-muted-foreground">{before} </span>
					<mark className="bg-caution/25 text-foreground rounded-[4px] px-1 font-medium">{text || "um?"}</mark>
					<span className="text-muted-foreground"> {after}</span>
					<span className="text-muted-foreground block text-[0.65rem] tabular-nums">
						{formatTime(start)}
						{isMaybe && (kind === "sound" ? " · Maybe: a sound without a word" : " · Maybe: could be meant")}
					</span>
				</span>
			</label>
			<Button variant="ghost" size="icon" className="size-6 shrink-0" title="Listen" aria-label={`Listen to ${text || "this sound"} at ${formatTime(start)}`} onClick={onListen}>
				<Play className="size-3" />
			</Button>
		</li>
	);
}
