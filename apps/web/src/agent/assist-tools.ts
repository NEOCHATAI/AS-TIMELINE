// Agent tools for the selection and for versions of the project.

import { keepVersion, restoreVersion } from "@/versions/actions";
import { describeReason } from "@/versions/describe";
import { listVersions } from "@/versions/storage";
import type { VersionInfo } from "@/versions/types";
import { core, describeTimeline, findClip, type Handler, handler, requireProject, toSeconds } from "./project-access";

const describeVersion = (version: VersionInfo) => ({
	versionId: version.id,
	kept: new Date(version.at).toISOString(),
	what: describeReason(version),
	duration: toSeconds(version.duration),
	clips: version.clips,
});

export const assistHandlers: Record<string, Handler> = {
	select_clips: handler<{ elementIds: string[] }>(({ elementIds }) => {
		requireProject();
		const elements = [...new Set(elementIds)].map((elementId) => ({ trackId: findClip(elementId).track.id, elementId }));
		core().selection.setSelectedElements({ elements });
		return { selected: elements.map(({ elementId }) => elementId) };
	}),

	list_versions: handler(async () => {
		const versions = await listVersions({ projectId: requireProject().metadata.id });
		return versions.map(describeVersion);
	}),

	keep_version: handler<{ name: string }>(async ({ name }) => {
		requireProject();
		return describeVersion(await keepVersion({ editor: core(), name }));
	}),

	restore_version: handler<{ versionId: string }>(async ({ versionId }) => {
		requireProject();
		const { missingMedia } = await restoreVersion({ editor: core(), id: versionId });
		return { ...describeTimeline(), ...(missingMedia > 0 && { missingMedia }) };
	}),
};
