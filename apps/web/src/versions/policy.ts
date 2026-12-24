// When a version is kept, and for how long.

import type { VersionInfo } from "./types";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** While someone edits, this often. */
export const KEEP_EVERY_MS = 5 * MINUTE;
const RECENT_LIMIT = 40;
const DAYS_LIMIT = 30;
const NAMED_LIMIT = 50;

export const isDue = ({ lastAt, now }: { lastAt: number | null; now: number }) =>
	lastAt === null || now - lastAt >= KEEP_EVERY_MS || now < lastAt;

/**
 * Versions to erase. The last day stays complete (up to a limit), older days
 * keep their last version, and what someone named stays much longer.
 */
export function findOutdated({ versions, now }: { versions: readonly VersionInfo[]; now: number }): string[] {
	const newestFirst = versions.toSorted((a, b) => b.at - a.at);
	const kept = new Set(newestFirst.filter(({ reason }) => reason === "named").slice(0, NAMED_LIMIT).map(({ id }) => id));
	const days = new Set<string>();
	let recent = 0;
	for (const { id, at, reason } of newestFirst) {
		if (reason === "named") continue;
		if (now - at < DAY) {
			if (recent++ < RECENT_LIMIT) kept.add(id);
			continue;
		}
		const day = new Date(at).toDateString();
		if (days.has(day) || days.size >= DAYS_LIMIT) continue;
		days.add(day);
		kept.add(id);
	}
	return versions.filter(({ id }) => !kept.has(id)).map(({ id }) => id);
}
