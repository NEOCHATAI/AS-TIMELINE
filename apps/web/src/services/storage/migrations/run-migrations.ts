import type { StorageMigration } from "./base";
import type { ProjectRecord } from "./transformers/types";

export type { ProjectRecord };

/** Runs what is missing on one project, without storing anything. */
export async function runMigrations({
	migrations,
	projectId,
	project,
}: {
	migrations: readonly StorageMigration[];
	projectId: string;
	project: ProjectRecord;
}): Promise<ProjectRecord> {
	let current = project;
	for (const migration of [...migrations].sort((a, b) => a.from - b.from)) {
		if (migration.from !== current.version) continue;
		const result = await migration.run({ projectId, project: current });
		if (result.skipped) break;
		current = result.project;
	}
	return current;
}
