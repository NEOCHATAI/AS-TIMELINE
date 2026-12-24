"use client";

import { useMemo, useRef, useState } from "react";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Segmented } from "@/components/ui/segmented";
import { SectionField } from "@/components/section";
import { prepareFonts } from "@/text/font-loading";
import type { PaintFrame } from "@/titles/components/animated-preview";
import { PresetTile } from "@/titles/components/preset-tile";
import { GALLERY_GRID } from "@/titles/components/title-gallery";
import { clipsPainter } from "@/titles/thumbnail";
import { balanceLines } from "../chunks";
import type { CaptionLook } from "../insert";
import { CAPTION_STYLES, captionStyleParams, getCaptionStyle, type CaptionPlace, type CaptionStyle } from "../styles";

const CANVAS = { width: 640, height: 400 };
const SAMPLE = "Every word lands right on time";
const SECONDS = 2.6;

async function stylePainter({ style }: { style: CaptionStyle }): Promise<PaintFrame> {
	const words = SAMPLE.split(" ");
	const text = style.maxLines === 1 ? "Every" : words.slice(0, style.maxChars < 20 ? 3 : words.length).join(" ");
	// Large enough to read: thumbnails show the style, not its size on a video.
	const scale = Math.min(3.2, 15 / style.size);
	const params = captionStyleParams({
		params: { content: balanceLines({ text, maxChars: Math.min(style.maxChars, 18) }).join("\n") },
		style,
		canvas: CANVAS,
		place: "middle",
		scale,
	});
	await prepareFonts([{ family: String(params.fontFamily), weight: String(params.fontWeight), style: String(params.fontStyle) }]);
	return clipsPainter({ clips: [{ type: "text", name: "Caption", start: 0, duration: SECONDS, params }], canvas: CANVAS });
}

function StyleTile({ style, isActive, onSelect }: { style: CaptionStyle; isActive: boolean; onSelect: () => void }) {
	const prepare = useMemo(() => () => stylePainter({ style }), [style]);
	return <PresetTile name={style.name} testId={`caption-${style.id}`} prepare={prepare} seconds={SECONDS} poster={SECONDS * 0.45} isActive={isActive} onSelect={onSelect} />;
}

const PLACES: ReadonlyArray<{ value: CaptionPlace; label: string }> = [
	{ value: "top", label: "Top" },
	{ value: "middle", label: "Middle" },
	{ value: "bottom", label: "Bottom" },
];

/** Picks how captions look. Changes to a style also reset its line length and place. */
export function CaptionStylePicker({ look, onChange }: { look: CaptionLook; onChange: (look: CaptionLook) => void }) {
	const style = getCaptionStyle(look.styleId) ?? CAPTION_STYLES[0];
	return (
		<div className="flex flex-col gap-3.5">
			<div className={GALLERY_GRID}>
				{CAPTION_STYLES.map((option) => (
					<StyleTile key={option.id} style={option} isActive={option.id === look.styleId} onSelect={() => onChange({ styleId: option.id, scale: look.scale })} />
				))}
			</div>
			<SectionField label="Place" inline>
				<Segmented label="Caption place" value={look.place ?? style.place} onChange={(place) => onChange({ ...look, place })} items={PLACES} />
			</SectionField>
			<Amount label="Size %" value={Math.round((look.scale ?? 1) * 100)} min={30} max={300} onCommit={(value) => onChange({ ...look, scale: value / 100 })} />
			<Amount label="Letters per line" value={look.maxChars ?? style.maxChars} min={4} max={120} onCommit={(maxChars) => onChange({ ...look, maxChars })} />
			<Amount label="Lines" value={look.maxLines ?? style.maxLines} min={1} max={6} onCommit={(maxLines) => onChange({ ...look, maxLines })} />
		</div>
	);
}

function Amount({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (value: number) => void }) {
	const [draft, setDraft] = useState<number | null>(null);
	const latest = useRef(value);
	return (
		<PropertyParamField
			param={{ key: label, label, type: "number", default: value, min, max, step: 1 }}
			value={draft ?? value}
			onPreview={(next) => {
				latest.current = Math.min(max, Math.max(min, Math.round(Number(next)) || min));
				setDraft(latest.current);
			}}
			onCommit={() => {
				if (draft !== null && latest.current !== value) onCommit(latest.current);
				setDraft(null);
			}}
		/>
	);
}
