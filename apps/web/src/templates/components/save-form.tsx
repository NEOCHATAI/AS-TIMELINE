"use client";

import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEditor } from "@/editor/use-editor";
import { saveTimeline } from "./actions";

export function SaveForm({ onDone }: { onDone: () => void }) {
	const editor = useEditor();
	const [name, setName] = useState("");
	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (await saveTimeline({ editor, name })) onDone();
	};
	return (
		<form onSubmit={(event) => void save(event)} className="bg-accent flex flex-col gap-2 rounded-[11px] p-3">
			<p className="text-xs">Your clips become places for other clips. Titles, effects and transitions stay. Music, stickers and keyframes aren't saved.</p>
			<Input size="sm" autoFocus value={name} maxLength={80} placeholder="Name of the template" aria-label="Name of the template" onChange={(event) => setName(event.target.value)} />
			<div className="flex justify-end gap-1.5">
				<Button type="button" variant="ghost" size="sm" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" size="sm" disabled={!name.trim()}>
					Save
				</Button>
			</div>
		</form>
	);
}
