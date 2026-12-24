"use client";

import { useRef, useState } from "react";
import { encodeLut, lutName, parseCube } from "@/effects/color/cube-lut";
import { Button } from "@/components/ui/button";

/** Pick a .cube file; it is stored inside the effect so the project carries it. */
export function LutPicker({
	value,
	onPreview,
	onCommit,
}: {
	value: string;
	onPreview: (value: string) => void;
	onCommit: () => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const name = value ? lutName(value) : null;

	const load = async (file: File) => {
		try {
			if (file.size > 40 * 1024 * 1024) throw new Error("That file is too big for a LUT.");
			const lut = parseCube(await file.text(), file.name.replace(/\.cube$/i, ""));
			onPreview(encodeLut(lut));
			onCommit();
			setError(null);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not read that file.");
		}
	};

	return (
		<div className="flex w-full flex-col gap-1.5">
			<div className="flex items-center gap-2">
				<Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
					{name ? "Replace…" : "Import .cube…"}
				</Button>
				{name ? (
					<>
						<span className="text-muted-foreground min-w-0 flex-1 truncate text-xs" title={name}>
							{name}
						</span>
						<Button
							variant="ghost"
							size="sm"
							onClick={() => {
								onPreview("");
								onCommit();
							}}
						>
							Remove
						</Button>
					</>
				) : null}
			</div>
			{error ? <p className="text-destructive text-xs">{error}</p> : null}
			<input
				ref={input}
				type="file"
				accept=".cube"
				className="hidden"
				data-testid="lut-file"
				onChange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = "";
					if (file) void load(file);
				}}
			/>
		</div>
	);
}
