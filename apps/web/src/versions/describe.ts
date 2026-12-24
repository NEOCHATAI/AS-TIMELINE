// Versions in words.

import { mediaTimeToSeconds, type MediaTime } from "@/wasm";
import type { VersionInfo, VersionReason } from "./types";

const REASONS: Record<VersionReason, string> = {
	opened: "When you opened it",
	auto: "While editing",
	named: "Kept by you",
	agent: "Before the agent's changes",
	restore: "Before going back",
};

export const describeReason = ({ name, reason }: Pick<VersionInfo, "name" | "reason">) => name ?? REASONS[reason];

export function describeDay({ at, now }: { at: number; now: number }): string {
	const day = new Date(at).toDateString();
	if (day === new Date(now).toDateString()) return "Today";
	const yesterday = new Date(now);
	yesterday.setDate(yesterday.getDate() - 1);
	if (day === yesterday.toDateString()) return "Yesterday";
	const isThisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
	return new Date(at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(!isThisYear && { year: "numeric" }) });
}

export function describeLength(duration: number): string {
	const seconds = Math.round(mediaTimeToSeconds({ time: duration as MediaTime }));
	const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
	const [hours, ...rest] = parts;
	return [...(hours > 0 ? [hours] : []), ...rest].map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, "0"))).join(":");
}

/** Newest first in, days in the same order out. */
export function groupByDay({ versions, now }: { versions: readonly VersionInfo[]; now: number }): Array<{ day: string; versions: VersionInfo[] }> {
	const days: Array<{ day: string; versions: VersionInfo[] }> = [];
	for (const version of versions) {
		const day = describeDay({ at: version.at, now });
		const last = days.at(-1);
		if (last?.day === day) last.versions.push(version);
		else days.push({ day, versions: [version] });
	}
	return days;
}
