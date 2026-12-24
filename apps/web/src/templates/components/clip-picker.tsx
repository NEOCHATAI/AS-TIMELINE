"use client";

import { useState } from "react";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEditor } from "@/editor/use-editor";
import type { MediaAsset } from "@/media/types";
import { cn } from "@/utils/ui";
import type { TemplateInfo } from "../apply";
import { MOST_CLIPS } from "../layout";
import { makeEdit } from "./actions";

const NO_SONG = "none";

/** Which photos and videos go into the template, in the order they are clicked. */
export function ClipPicker({ template, onDone }: { template: TemplateInfo; onDone: () => void }) {
	const editor = useEditor();
	const media = useEditor((e) => e.media.getAssets()).filter(({ ephemeral }) => !ephemeral);
	const pictures = media.filter(({ type }) => type !== "audio");
	const songs = media.filter(({ type }) => type === "audio");
	const [picked, setPicked] = useState<string[]>([]);
	const [song, setSong] = useState(NO_SONG);
	const [isMaking, setIsMaking] = useState(false);
	const showMedia = useAssetsPanelStore((state) => state.setActiveTab);

	// A file can be deleted while this is open.
	const chosen = picked.filter((id) => pictures.some((asset) => asset.id === id));
	const toggle = (id: string) => setPicked(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id].slice(0, MOST_CLIPS));

	const make = async () => {
		setIsMaking(true);
		const mediaIds = [...chosen, ...(songs.some(({ id }) => id === song) ? [song] : [])];
		const isMade = await makeEdit({ editor, templateId: template.id, mediaIds });
		setIsMaking(false);
		if (isMade) onDone();
	};

	if (pictures.length === 0) {
		return (
			<div className="flex flex-col items-center gap-3 py-8 text-center">
				<p className="text-muted-foreground text-xs">Add some photos or videos to your project first.</p>
				<Button size="sm" onClick={() => showMedia("media")}>
					Go to Media
				</Button>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-3">
			<p className="text-muted-foreground text-xs">
				{template.about} Best with {template.slots} {template.slots === 1 ? "clip" : "clips"}, but any number works.
			</p>
			<div className="flex items-center justify-between gap-2">
				<h3 className="text-xs font-medium">Click your clips in order</h3>
				<Button variant="ghost" size="sm" className="text-xs" onClick={() => setPicked(chosen.length > 0 ? [] : pictures.slice(0, MOST_CLIPS).map(({ id }) => id))}>
					{chosen.length > 0 ? "Clear" : "Pick all"}
				</Button>
			</div>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(4.6rem,1fr))] gap-1.5">
				{pictures.map((asset) => (
					<ClipTile key={asset.id} asset={asset} place={chosen.indexOf(asset.id) + 1} onToggle={() => toggle(asset.id)} />
				))}
			</div>
			{songs.length > 0 && (
				<label className="flex items-center justify-between gap-3 text-xs">
					Music
					<Select value={song} onValueChange={setSong}>
						<SelectTrigger className="w-40 min-w-0" aria-label="Music">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value={NO_SONG}>No music</SelectItem>
							{songs.map(({ id, name }) => (
								<SelectItem key={id} value={id}>
									{name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</label>
			)}
			<Button disabled={chosen.length === 0 || isMaking} onClick={() => void make()}>
				{isMaking ? "Making your edit…" : chosen.length === 0 ? "Pick at least one clip" : `Make the edit with ${chosen.length} ${chosen.length === 1 ? "clip" : "clips"}`}
			</Button>
			<p className="text-muted-foreground text-[0.65rem]">It starts where the playhead is. If the timeline has beat markers, the cuts land on them.</p>
		</div>
	);
}

function ClipTile({ asset, place, onToggle }: { asset: MediaAsset; place: number; onToggle: () => void }) {
	const picture = asset.thumbnailUrl ?? (asset.type === "image" ? asset.url : undefined);
	const isPicked = place > 0;
	return (
		<button
			type="button"
			aria-pressed={isPicked}
			aria-label={isPicked ? `${asset.name}, number ${place}` : asset.name}
			title={asset.name}
			onClick={onToggle}
			className={cn(
				"bg-accent relative aspect-square cursor-pointer overflow-hidden rounded-[9px] outline-none transition-[box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-primary/50",
				isPicked ? "shadow-[0_0_0_2px_var(--primary)]" : "shadow-[inset_0_0_0_0.5px_var(--border)]",
			)}
		>
			{picture ? <img src={picture} alt="" draggable={false} className="size-full object-cover" /> : <span className="text-muted-foreground block truncate px-1 text-[0.65rem]">{asset.name}</span>}
			{isPicked && (
				<span className="bg-primary text-primary-foreground absolute top-1 right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[0.65rem] font-semibold tabular-nums">{place}</span>
			)}
		</button>
	);
}
