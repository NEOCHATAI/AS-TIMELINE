"use client";

import { Image02Icon, MusicNote03Icon, Video01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { EditorCore } from "@/core";
import { replaceClip } from "@/editing/actions";
import { findClips } from "@/editing/clips";
import { fitsClip } from "@/editing/replace";
import { useEditor } from "@/editor/use-editor";
import { addMediaFiles } from "@/media/import-files";
import type { MediaAsset } from "@/media/types";
import type { ElementRef } from "@/timeline/types";
import { attempt } from "./attempt";

const useReplaceDialog = create<{ clip: ElementRef | null }>()(() => ({ clip: null }));

const close = () => useReplaceDialog.setState({ clip: null });
const elementOf = ({ editor, clip }: { editor: EditorCore; clip: ElementRef }) =>
	findClips({ tracks: editor.scenes.getActiveScene().tracks, refs: [clip] })[0]?.element;

/** Lets a person pick what goes in a clip instead of its file. */
export function openReplaceClip({ clip }: { clip: ElementRef }): void {
	useReplaceDialog.setState({ clip });
}

export function ReplaceClipDialog() {
	const clip = useReplaceDialog((state) => state.clip);
	return (
		<Dialog open={clip !== null} onOpenChange={(isOpen) => !isOpen && close()}>
			<DialogContent>{clip && <Choices clip={clip} />}</DialogContent>
		</Dialog>
	);
}

/** Fewer files than this are quicker to look through than to search. */
const SEARCH_FROM = 9;

function Choices({ clip }: { clip: ElementRef }) {
	const editor = useEditor();
	const assets = useEditor((e) => e.media.getAssets());
	const [search, setSearch] = useState("");
	const [isAdding, setIsAdding] = useState(false);
	const picker = useRef<HTMLInputElement>(null);

	const element = elementOf({ editor, clip });
	const current = element && "mediaId" in element ? element.mediaId : null;
	const fitting = element ? assets.filter((asset) => asset.id !== current && fitsClip({ element, asset })) : [];
	const wanted = search.trim().toLowerCase();
	const shown = wanted ? fitting.filter(({ name }) => name.toLowerCase().includes(wanted)) : fitting;
	const isSound = element?.type === "audio";

	const use = (asset: MediaAsset) => {
		attempt(() => {
			const { isShorter } = replaceClip({ editor, ...clip, mediaId: asset.id });
			close();
			if (isShorter) toast.info("The clip is shorter now, because the new file is.");
		});
	};
	const add = async (files: File[]) => {
		setIsAdding(true);
		try {
			const [asset] = await addMediaFiles({ editor, files });
			// The dialog may have been closed, or opened for another clip, while the file was read.
			if (asset && useReplaceDialog.getState().clip === clip) use(asset);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "That file couldn't be added.");
		} finally {
			setIsAdding(false);
		}
	};

	return (
		<>
			<DialogHeader>
				<DialogTitle>Replace clip</DialogTitle>
				<DialogDescription>Pick what goes in this clip. Its place, length, effects and position stay.</DialogDescription>
			</DialogHeader>
			<DialogBody>
				{fitting.length >= SEARCH_FROM && (
					<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your media" aria-label="Search your media" />
				)}
				{shown.length > 0 ? (
					<div className="grid max-h-80 grid-cols-3 gap-3 overflow-y-auto p-0.5 sm:grid-cols-4">
						{shown.map((asset) => (
							<button
								key={asset.id}
								type="button"
								onClick={() => use(asset)}
								className="group focus-visible:ring-ring flex min-w-0 flex-col gap-1.5 rounded text-left outline-hidden focus-visible:ring-2"
							>
								<Thumbnail asset={asset} />
								<span className="text-muted-foreground group-hover:text-foreground truncate text-xs">{asset.name}</span>
							</button>
						))}
					</div>
				) : (
					<p className="text-muted-foreground text-sm">
						{wanted ? "No media with that name." : `There ${isSound ? "is no other sound" : "are no other videos or photos"} in this project yet.`}
					</p>
				)}
				<input
					ref={picker}
					type="file"
					hidden
					accept={isSound ? "audio/*,video/*" : "video/*,image/*"}
					onChange={(event) => {
						const files = Array.from(event.target.files ?? []);
						event.target.value = "";
						if (files.length > 0) void add(files);
					}}
				/>
			</DialogBody>
			<DialogFooter>
				<Button variant="outline" onClick={close}>
					Cancel
				</Button>
				<Button disabled={isAdding} onClick={() => picker.current?.click()}>
					Choose a file
				</Button>
			</DialogFooter>
		</>
	);
}

function Thumbnail({ asset }: { asset: MediaAsset }) {
	const picture = asset.type === "image" ? asset.url : asset.thumbnailUrl;
	const icon = asset.type === "audio" ? MusicNote03Icon : asset.type === "image" ? Image02Icon : Video01Icon;
	return (
		<span className="bg-muted relative flex aspect-video w-full items-center justify-center overflow-hidden rounded">
			{picture ? (
				<Image src={picture} alt="" fill sizes="10rem" className="object-cover" loading="lazy" unoptimized />
			) : (
				<HugeiconsIcon icon={icon} className="text-muted-foreground size-5" />
			)}
			{asset.type !== "image" && asset.duration ? (
				<span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white">{formatLength(asset.duration)}</span>
			) : null}
		</span>
	);
}

function formatLength(seconds: number): string {
	const whole = Math.round(seconds);
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}