"use client";

import { ColorsIcon, MusicNote03Icon, ScissorIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useActionHandler } from "@/actions/use-action-handler";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { LiquidGlass } from "@/components/ui/liquid-glass";
import { Segmented } from "@/components/ui/segmented";
import { EditorCore } from "@/core";
import { useWorkspaceStore, type Workspace } from "@/editor/workspace-store";

/** The timeline is built anew in the next workspace and picks up from here. */
function rememberPlayhead() {
	const { project, playback } = EditorCore.getInstance();
	project.setTimelineViewState({
		viewState: { ...project.getTimelineViewState(), playheadTime: playback.getCurrentTime() },
	});
}

export function WorkspaceSwitcher() {
	const workspace = useWorkspaceStore((state) => state.workspace);
	const setWorkspace = useWorkspaceStore((state) => state.setWorkspace);
	const switchTo = (next: Workspace) => {
		if (next === workspace) return;
		rememberPlayhead();
		setWorkspace(next);
	};
	const keys = {
		edit: useShortcutLabel("workspace-edit"),
		color: useShortcutLabel("workspace-color"),
		audio: useShortcutLabel("workspace-audio"),
	};
	useActionHandler("workspace-edit", () => switchTo("edit"), undefined);
	useActionHandler("workspace-color", () => switchTo("color"), undefined);
	useActionHandler("workspace-audio", () => switchTo("audio"), undefined);

	const withKey = (label: string, key: string) => (key ? `${label} (${key})` : label);

	return (
		<LiquidGlass className="relative rounded-full">
			<Segmented
				isFloating
				label="Workspace"
				value={workspace}
				onChange={switchTo}
				items={[
					{ value: "edit", label: "Edit", icon: <HugeiconsIcon icon={ScissorIcon} />, title: withKey("Cut, titles, effects", keys.edit) },
					{ value: "color", label: "Color", icon: <HugeiconsIcon icon={ColorsIcon} />, title: withKey("Wheels, curves, looks, scopes", keys.color) },
					{ value: "audio", label: "Audio", icon: <HugeiconsIcon icon={MusicNote03Icon} />, title: withKey("Mixer, meters, clean-up", keys.audio) },
				]}
			/>
		</LiquidGlass>
	);
}
