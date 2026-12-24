"use client";

import { useState } from "react";
import { Section, SectionContent, SectionField, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import type { ImageElement, TimelineElement, VideoElement } from "@/timeline";
import { cutOutClip, cutOutPicture, setCutout, uncutParts } from "../actions";
import { CUTOUT_MODELS, getCutoutModel } from "../models";
import type { ClipCutout, CutoutModelId } from "../types";
import { startCutout, stopCutout, useCutoutWork } from "../work-store";

export function CutoutTab({ element, trackId }: { element: VideoElement | ImageElement; trackId: string }) {
	return (
		<Section sectionKey={`${element.id}:cutout`}>
			<SectionHeader>
				<SectionTitle>Remove the background</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					{element.type === "video" ? <VideoCutout element={element} trackId={trackId} /> : <PictureCutout element={element} />}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}

function VideoCutout({ element, trackId }: { element: VideoElement; trackId: string }) {
	const editor = useEditor();
	const work = useCutoutWork(({ work }) => (work?.clipId === element.id ? work : null));
	const mattes = useEditor((e) => e.media.getAssets().find(({ id }) => id === element.mediaId)?.mattes);
	const { cutout } = element;
	const start = (model: CutoutModelId) =>
		void startCutout({ clipId: element.id, job: (running) => cutOutClip({ editor, clip: element, model, ...running }) });
	const isMissingSome = cutout && uncutParts({ clip: element, mattes, model: cutout.model }).length > 0;

	if (work) return <CutoutProgressBar stage={work.stage} share={work.share} />;
	return (
		<>
			<Segmented
				label="Remove the background"
				value={cutout?.model ?? "off"}
				onChange={(value) => (value === "off" ? setCutout({ editor, trackId, clipId: element.id, cutout: undefined }) : start(value))}
				items={[{ value: "off", label: "Off" }, ...CUTOUT_MODELS.map(({ id, name, about }) => ({ value: id, label: name, title: about }))]}
			/>
			{cutout ? (
				<>
					{isMissingSome && (
						<Button variant="secondary" size="sm" onClick={() => start(cutout.model)}>
							Cut out the new part too
						</Button>
					)}
					<EdgeSettings key={element.id} element={element} trackId={trackId} cutout={cutout} />
				</>
			) : (
				<DownloadNote />
			)}
		</>
	);
}

function PictureCutout({ element }: { element: ImageElement }) {
	const editor = useEditor();
	const work = useCutoutWork(({ work }) => (work?.clipId === element.id ? work : null));
	if (work) return <CutoutProgressBar stage={work.stage} share={work.share} />;
	return (
		<>
			<div className="grid grid-cols-2 gap-1.5">
				{CUTOUT_MODELS.map(({ id, name, about }) => (
					<Button
						key={id}
						variant="secondary"
						size="sm"
						title={about}
						onClick={() => void startCutout({ clipId: element.id, job: (running) => cutOutPicture({ editor, clip: element, model: id, ...running }) })}
					>
						{name}
					</Button>
				))}
			</div>
			<p className="text-muted-foreground text-xs">Adds a copy without background to your media and puts it here. Undo brings the photo back.</p>
			<DownloadNote />
		</>
	);
}

function DownloadNote() {
	const sizes = CUTOUT_MODELS.map(({ name, megabytes }) => `${name.toLowerCase()} ${megabytes} MB`).join(", ");
	return <p className="text-muted-foreground text-xs">Runs on this computer. The first time, the app downloads what it needs ({sizes}).</p>;
}

function CutoutProgressBar({ stage, share }: { stage: "download" | "work"; share: number }) {
	return (
		<div className="flex flex-col gap-2" role="status">
			<div className="flex items-center justify-between text-xs">
				<span className="text-muted-foreground">{stage === "download" ? "Downloading, only this once" : "Finding the edges"}</span>
				<span className="tabular-nums">{Math.round(share * 100)}%</span>
			</div>
			<div className="bg-foreground/10 h-1.5 overflow-hidden rounded-full">
				<div className="bg-primary h-full rounded-full transition-[width]" style={{ width: `${share * 100}%` }} />
			</div>
			<Button variant="secondary" size="sm" onClick={stopCutout}>
				Stop
			</Button>
		</div>
	);
}

function EdgeSettings({ element, trackId, cutout }: { element: VideoElement; trackId: string; cutout: ClipCutout }) {
	const editor = useEditor();
	const show = (change: Partial<ClipCutout>) => {
		const updates: Partial<TimelineElement> = { cutout: { ...cutout, ...change } };
		editor.timeline.previewElements({ updates: [{ trackId, elementId: element.id, updates }] });
	};
	const save = (change: Partial<ClipCutout>) => {
		editor.timeline.discardPreview();
		setCutout({ editor, trackId, clipId: element.id, cutout: { ...cutout, ...change } });
	};
	return (
		<>
			<EdgeSlider label="Edge" value={cutout.grow} min={-100} onShow={(grow) => show({ grow })} onSave={(grow) => save({ grow })} />
			<EdgeSlider label="Softness" value={cutout.soften} min={0} onShow={(soften) => show({ soften })} onSave={(soften) => save({ soften })} />
			<div className="flex items-center justify-between">
				<span className="text-sm">Keep the background instead</span>
				<Switch checked={cutout.isInverted} onCheckedChange={(isInverted) => save({ isInverted })} aria-label="Keep the background instead" />
			</div>
			<p className="text-muted-foreground text-xs">Made with {getCutoutModel(cutout.model).repo.split("/")[1]}. Put another clip on the track below to fill the background.</p>
		</>
	);
}

function EdgeSlider({ label, value, min, onShow, onSave }: { label: string; value: number; min: number; onShow: (value: number) => void; onSave: (value: number) => void }) {
	const [dragged, setDragged] = useState<number | null>(null);
	const shown = dragged ?? value;
	return (
		<SectionField label={label}>
			<div className="flex items-center gap-3">
				<Slider
					aria-label={label}
					value={[shown]}
					min={min}
					max={100}
					onValueChange={([next]) => {
						setDragged(next);
						onShow(next);
					}}
					onValueCommit={([next]) => {
						setDragged(null);
						onSave(next);
					}}
				/>
				<span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{shown}</span>
			</div>
		</SectionField>
	);
}
