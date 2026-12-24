"use client";

import { type FormEvent, useEffect } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import { GALLERY_GRID } from "@/titles/components/title-gallery";
import { stockHost } from "../host";
import { stopListening } from "../listen";
import { SERVICE_NAMES, serviceList } from "../search";
import { type StockResults, useStock } from "../store";
import type { StockKind } from "../types";
import { copyCredits } from "./actions";
import { PictureCard } from "./picture-card";
import { SoundRow } from "./sound-row";

const KINDS: ReadonlyArray<{ value: StockKind; label: string }> = [
	{ value: "video", label: "Videos" },
	{ value: "image", label: "Photos" },
	{ value: "audio", label: "Sounds" },
];

/** Free photos, videos and sounds. Nothing is sent anywhere until a search is started. */
export function StockView() {
	const editor = useEditor();
	const { kind, query, withShareAlike, results, change, search } = useStock();
	const found = results[kind];
	const isAvailable = stockHost() !== null;

	useEffect(() => stopListening, []);

	const submit = (event: FormEvent) => {
		event.preventDefault();
		void search();
	};

	return (
		<PanelView
			title="Stock"
			actions={
				<Button variant="ghost" size="sm" className="text-xs" title="Text for the video's description" onClick={() => void copyCredits({ editor })}>
					Copy credits
				</Button>
			}
		>
			<div className="flex flex-col gap-3">
				<Segmented
					label="What to look for"
					value={kind}
					items={KINDS}
					onChange={(value) => {
						stopListening();
						change({ kind: value });
					}}
				/>
				<form onSubmit={submit} className="flex gap-1.5" role="search">
					<Input
						size="sm"
						value={query}
						maxLength={120}
						placeholder="Search free media"
						aria-label="Search free media"
						containerClassName="min-w-0 flex-1"
						showClearIcon
						onClear={() => change({ query: "" })}
						onChange={(event) => change({ query: event.target.value })}
					/>
					<Button type="submit" size="sm" disabled={!isAvailable || !query.trim() || (found?.waitingFor.length ?? 0) > 0}>
						Search
					</Button>
				</form>
				<p className="text-muted-foreground text-[0.7rem]">
					{isAvailable ? `Your search words go to ${serviceList({ kind })}. Nothing else is sent.` : "Stock media needs the desktop app."}
				</p>
				<label className="flex cursor-pointer items-center justify-between gap-3 text-xs">
					<span className="flex flex-col">
						Include share-alike (CC BY-SA)
						<span className="text-muted-foreground text-[0.65rem]">Your finished video must then have the same licence.</span>
					</span>
					<Switch checked={withShareAlike} onCheckedChange={(isOn) => change({ withShareAlike: isOn })} />
				</label>
				{found && <Results results={found} />}
				<Notes kind={kind} hasOpenverse={kind === "audio" || (found?.items.some(({ service }) => service === "openverse") ?? false)} />
			</div>
		</PanelView>
	);
}

function Results({ results }: { results: StockResults }) {
	const loadMore = useStock((state) => state.loadMore);
	const { search, items, next, extra, problems, waitingFor } = results;
	const isLoading = waitingFor.length > 0;
	const hasMore = Object.keys(next).length > 0;
	return (
		<section aria-label={`Results for ${search.query}`} aria-busy={isLoading} className="flex flex-col gap-3">
			{problems.map((problem) => (
				<p key={problem} role="alert" className="bg-accent rounded-[10px] px-3 py-2 text-xs">
					{problem}
				</p>
			))}
			{items.length > 0 &&
				(search.kind === "audio" ? (
					<ul className="flex flex-col gap-2.5">
						{items.map((item) => (
							<SoundRow key={item.id} item={item} />
						))}
					</ul>
				) : (
					<div className={GALLERY_GRID}>
						{items.map((item) => (
							<PictureCard key={item.id} item={item} />
						))}
					</div>
				))}
			{isLoading && (
				<p className="text-muted-foreground flex items-center justify-center gap-2 py-4 text-xs">
					<Spinner /> {waitingFor.map((service) => SERVICE_NAMES[service]).join(" and ")}
				</p>
			)}
			{!isLoading && items.length === 0 && problems.length === 0 && (
				<p className="text-muted-foreground py-6 text-center text-xs">Nothing free to use was found for “{search.query}”. Try another word, in English.</p>
			)}
			{!isLoading && (
				<div className="flex flex-wrap justify-center gap-1.5">
					{hasMore && (
						<Button variant="outline" size="sm" onClick={() => void loadMore()}>
							{problems.length > 0 && items.length === 0 ? "Try again" : "Show more"}
						</Button>
					)}
					{extra.map((service) => (
						<Button key={service} variant="outline" size="sm" onClick={() => void loadMore([service])}>
							Search {SERVICE_NAMES[service]} too
						</Button>
					))}
				</div>
			)}
		</section>
	);
}

/** What the libraries ask to be said, and what to look out for. */
function Notes({ kind, hasOpenverse }: { kind: StockKind; hasOpenverse: boolean }) {
	return (
		<div className="text-muted-foreground flex flex-col gap-1.5 text-[0.65rem]">
			{hasOpenverse && <p>Made using Openverse, but not endorsed or certified by Openverse. It allows only a few searches a day.</p>}
			{kind === "video" && <p>Music in NASA films can belong to others. Mute it if you aren't sure.</p>}
			<p>Free to use in your videos, also for work. People, brands and artworks that are shown can have rights of their own.</p>
		</div>
	);
}
