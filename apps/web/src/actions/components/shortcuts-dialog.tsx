"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	type KeyboardShortcut,
	useKeyboardShortcutsHelp,
} from "@/actions/use-keyboard-shortcuts-help";
import { ACTIONS } from "@/actions";
import { shortcutParts } from "@/actions/format-shortcut";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/ui";

/** What the mouse does with keys held. These can't be changed. */
const MOUSE = [
	{ keys: "alt", does: "Drag a clip to change what it shows (slip)" },
	{ keys: "ctrl+alt", does: "Drag a clip between its neighbours (slide)" },
	{ keys: "alt", does: "Drag a cut to move it (roll)" },
	{ keys: "shift", does: "Drag without snapping" },
	{ keys: "alt", does: "Click one clip out of a linked group" },
] as const;

export function ShortcutsDialog({
	isOpen,
	onOpenChange,
}: {
	isOpen: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [recording, setRecording] = useState<KeyboardShortcut | null>(null);
	const [query, setQuery] = useState("");
	const {
		updateKeybinding,
		removeKeybinding,
		getKeybindingString,
		validateKeybinding,
		getKeybindingsForAction,
		setIsRecording,
		resetToDefaults,
	} = useKeybindingsStore();
	const { groups } = useKeyboardShortcutsHelp();

	const stopRecording = () => {
		setRecording(null);
		setIsRecording(false);
	};

	useEffect(() => {
		if (!recording) return;

		const handleKeyDown = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopPropagation();
			if (event.key === "Escape") {
				setRecording(null);
				setIsRecording(false);
				return;
			}

			const key = getKeybindingString(event);
			if (!key) return;
			const conflict = validateKeybinding({ key, action: recording.action });
			if (conflict) {
				toast.error(
					`That key already does "${ACTIONS[conflict.existingAction].description}"`,
				);
			} else {
				for (const old of getKeybindingsForAction(recording.action)) {
					removeKeybinding(old);
				}
				updateKeybinding({ key, action: recording.action });
			}
			setRecording(null);
			setIsRecording(false);
		};

		// Capture phase, so Escape cancels the recording instead of closing the window.
		document.addEventListener("keydown", handleKeyDown, true);
		return () => document.removeEventListener("keydown", handleKeyDown, true);
	}, [
		recording,
		getKeybindingString,
		updateKeybinding,
		removeKeybinding,
		validateKeybinding,
		getKeybindingsForAction,
		setIsRecording,
	]);

	const needle = query.trim().toLowerCase();
	const shown = groups
		.map((group) => ({
			...group,
			shortcuts: group.shortcuts.filter(
				(shortcut) =>
					!needle ||
					shortcut.description.toLowerCase().includes(needle) ||
					shortcut.keys.some((key) => key.includes(needle)),
			),
		}))
		.filter((group) => group.shortcuts.length > 0);
	const mouse = MOUSE.filter(({ keys, does }) => !needle || does.toLowerCase().includes(needle) || keys.includes(needle));

	return (
		<Dialog
			open={isOpen}
			onOpenChange={(open) => {
				stopRecording();
				setQuery("");
				onOpenChange(open);
			}}
		>
			<DialogContent className="flex max-h-[85vh] max-w-3xl flex-col p-0">
				<DialogHeader>
					<DialogTitle>Keyboard shortcuts</DialogTitle>
				</DialogHeader>

				<DialogBody className="scrollbar-thin grow overflow-y-auto">
					<Input
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="Search, e.g. split or zoom"
						aria-label="Search shortcuts"
						className="mb-4"
					/>
					<div className="columns-1 gap-6 md:columns-2">
						{shown.map((group) => (
							<section key={group.title} className="mb-5 break-inside-avoid">
								<h3 className="text-muted-foreground mb-1 text-xs font-semibold">
									{group.title}
								</h3>
								{group.shortcuts.map((shortcut) => (
									<ShortcutRow
										key={shortcut.action}
										shortcut={shortcut}
										isRecording={shortcut.action === recording?.action}
										onRecord={() => {
											setRecording(shortcut);
											setIsRecording(true);
										}}
									/>
								))}
							</section>
						))}
						{mouse.length > 0 && (
							<section className="mb-5 break-inside-avoid">
								<h3 className="text-muted-foreground mb-1 text-xs font-semibold">With the mouse</h3>
								{mouse.map(({ keys, does }) => (
									<div key={does} className="flex items-center justify-between gap-3 px-2 py-1">
										<span className="text-sm">{does}</span>
										<span className="flex shrink-0 gap-0.5">
											{shortcutParts(keys).map((part) => (
												<kbd key={part} className="keycap">
													{part}
												</kbd>
											))}
										</span>
									</div>
								))}
							</section>
						)}
					</div>
					{shown.length === 0 && mouse.length === 0 && (
						<p className="text-muted-foreground text-sm">Nothing matches "{query}".</p>
					)}
				</DialogBody>
				<DialogFooter className="items-center justify-between sm:justify-between">
					<span className="text-muted-foreground text-xs">
						Click a row, then press the new key.
					</span>
					<Button variant="outline" onClick={resetToDefaults}>
						Reset to default
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function ShortcutRow({
	shortcut,
	isRecording,
	onRecord,
}: {
	shortcut: KeyboardShortcut;
	isRecording: boolean;
	onRecord: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onRecord}
			className={cn(
				"hover:bg-accent flex w-full items-center justify-between gap-3 rounded-md px-2 py-1 text-left",
				isRecording && "bg-accent",
			)}
		>
			<span className="text-sm">{shortcut.description}</span>
			<span className="flex shrink-0 items-center gap-2">
				{isRecording ? (
					<span className="text-primary text-xs">Press a key…</span>
				) : shortcut.keys.length === 0 ? (
					<span className="text-muted-foreground text-xs">Set a key</span>
				) : (
					shortcut.keys.map((key) => (
						<span key={key} className="flex gap-0.5">
							{shortcutParts(key).map((part) => (
								<kbd key={part} className="keycap">
									{part}
								</kbd>
							))}
						</span>
					))
				)}
			</span>
		</button>
	);
}
