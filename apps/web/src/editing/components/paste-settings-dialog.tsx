"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { EditorCore } from "@/core";
import { getCopiedSettings, pasteSettings, type SettingsChoice } from "@/editing/actions";
import { type SettingsGroup, TIMING_GROUP } from "@/editing/paste-settings";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "./attempt";

const usePasteDialog = create<{ choices: SettingsChoice[] | null }>()(() => ({ choices: null }));

const close = () => usePasteDialog.setState({ choices: null });

/** Asks which settings of the copied clip the selected clips should get. */
export function openPasteSettings({ editor }: { editor: EditorCore }): void {
	const choices = getCopiedSettings({ editor });
	if (choices.length === 0) {
		toast.error(
			editor.clipboard.getEntry()?.type === "elements"
				? "Select the clips that should get the settings first."
				: "Copy a clip first. Then select the clips that should get its settings.",
		);
		return;
	}
	usePasteDialog.setState({ choices });
}

export function PasteSettingsDialog() {
	const choices = usePasteDialog((state) => state.choices);
	return (
		<Dialog open={choices !== null} onOpenChange={(isOpen) => !isOpen && close()}>
			<DialogContent className="max-w-sm">{choices && <Choices choices={choices} />}</DialogContent>
		</Dialog>
	);
}

function Choices({ choices }: { choices: SettingsChoice[] }) {
	const editor = useEditor();
	const id = useId();
	const [picked, setPicked] = useState<ReadonlySet<SettingsGroup>>(
		() => new Set(choices.flatMap((choice) => (choice.isChanged && choice.id !== TIMING_GROUP ? [choice.id] : []))),
	);
	const toggle = (group: SettingsGroup, isPicked: boolean) =>
		setPicked((current) => {
			const next = new Set(current);
			if (isPicked) next.add(group);
			else next.delete(group);
			return next;
		});

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				if (attempt(() => pasteSettings({ editor, groups: [...picked] }))) close();
			}}
		>
			<DialogHeader>
				<DialogTitle>Paste settings</DialogTitle>
				<DialogDescription>Pick what the selected clips take over from the clip you copied.</DialogDescription>
			</DialogHeader>
			<DialogBody className="gap-3">
				{choices.map((choice) => (
					<div key={choice.id} className="flex items-center gap-2.5">
						<Checkbox
							id={`${id}-${choice.id}`}
							checked={picked.has(choice.id)}
							onCheckedChange={(isChecked) => toggle(choice.id, isChecked === true)}
						/>
						<Label htmlFor={`${id}-${choice.id}`} className="flex-1">
							{choice.label}
						</Label>
						<span className="text-muted-foreground text-xs">
							{!choice.isChanged ? "Not changed, sets it back" : choice.id === TIMING_GROUP ? "Changes the length" : null}
						</span>
					</div>
				))}
			</DialogBody>
			<DialogFooter>
				<Button type="button" variant="outline" onClick={close}>
					Cancel
				</Button>
				<Button type="submit" disabled={picked.size === 0}>
					Paste
				</Button>
			</DialogFooter>
		</form>
	);
}