import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { Problem, Row } from "@/export/components/fields";
import type { StillFormat } from "../actions";

const FORMATS: Array<{ value: StillFormat; label: string }> = [
	{ value: "png", label: "PNG" },
	{ value: "jpg", label: "JPG" },
];

export function PictureSetup({ error, onExport }: { error: string | null; onExport: (format: StillFormat) => Promise<void> }) {
	const { width, height } = useEditor((e) => e.project.getActive().settings.canvasSize);
	const isEmpty = useEditor((e) => e.timeline.getTotalDuration() === 0);
	const [format, setFormat] = useState<StillFormat>("png");
	const [isSaving, setIsSaving] = useState(false);

	const save = async () => {
		setIsSaving(true);
		await onExport(format);
		setIsSaving(false);
	};

	return (
		<>
			<div className="group-card text-xs">
				<Row label="Format">
					<Segmented label="Format" value={format} items={FORMATS} onChange={setFormat} />
				</Row>
			</div>
			{error && <Problem>{error}</Problem>}
			<div className="flex items-center justify-between gap-3">
				<p className="text-muted-foreground tabular text-xs leading-relaxed">
					The frame at the playhead
					<br />
					{width} × {height}
				</p>
				<Button disabled={isEmpty || isSaving} onClick={save}>
					{isEmpty ? "Nothing to export" : "Save picture"}
				</Button>
			</div>
		</>
	);
}
