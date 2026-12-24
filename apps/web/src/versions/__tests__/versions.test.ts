import { describe, expect, test } from "bun:test";
import { runMigrations } from "@/services/storage/migrations/run-migrations";
import type { StorageMigration } from "@/services/storage/migrations/base";
import { describeReason, groupByDay } from "../describe";
import { pack, unpack } from "../pack";
import { findOutdated, isDue, KEEP_EVERY_MS } from "../policy";
import type { VersionInfo, VersionReason } from "../types";

const HOUR = 3_600_000;
const now = new Date(2026, 5, 20, 12).getTime();
const version = (at: number, reason: VersionReason = "auto"): VersionInfo => ({ id: `${reason}-${at}`, at, reason, duration: 0, clips: 0 });
const keptOf = (versions: VersionInfo[]) => {
	const gone = new Set(findOutdated({ versions, now }));
	return versions.filter(({ id }) => !gone.has(id));
};

describe("which versions stay", () => {
	test("everything of the last day, up to the limit, newest first", () => {
		const versions = Array.from({ length: 60 }, (_, index) => version(now - index * 5 * 60_000));
		const kept = keptOf(versions);
		expect(kept).toHaveLength(40);
		expect(kept).toEqual(versions.slice(0, 40));
	});

	test("the last one of each earlier day", () => {
		const day = (back: number, hour: number) => version(new Date(2026, 5, 20 - back, hour).getTime());
		const versions = [day(3, 9), day(3, 17), day(2, 8), day(2, 23)];
		expect(keptOf(versions)).toEqual([versions[1], versions[3]]);
	});

	test("nothing older than thirty kept days, except what was named", () => {
		const versions = Array.from({ length: 45 }, (_, index) => version(now - (index + 2) * 24 * HOUR));
		const named = version(now - 400 * 24 * HOUR, "named");
		const kept = keptOf([...versions, named]);
		expect(kept).toHaveLength(31);
		expect(kept).toContain(named);
	});

	test("a named version doesn't use up a place", () => {
		const named = Array.from({ length: 10 }, (_, index) => version(now - index, "named"));
		const others = Array.from({ length: 40 }, (_, index) => version(now - HOUR - index));
		expect(findOutdated({ versions: [...named, ...others], now })).toEqual([]);
	});
});

test("a version is due after five minutes, and when the clock went back", () => {
	expect(isDue({ lastAt: null, now })).toBe(true);
	expect(isDue({ lastAt: now - KEEP_EVERY_MS + 1, now })).toBe(false);
	expect(isDue({ lastAt: now - KEEP_EVERY_MS, now })).toBe(true);
	expect(isDue({ lastAt: now + HOUR, now })).toBe(true);
});

test("a project comes back the way it was packed, and much smaller", async () => {
	const project = { name: "Prøve 🎬", clips: Array.from({ length: 500 }, (_, index) => ({ id: index, type: "video", start: index * 1000 })) };
	const packed = await pack(project);
	expect(packed.size).toBeLessThan(JSON.stringify(project).length / 3);
	expect(await unpack(packed)).toEqual(project);
});

test("an old version runs only the steps it still needs", async () => {
	const step = (from: number) => ({ from, to: from + 1, run: async ({ project }: { project: Record<string, unknown> }) => ({ skipped: false, project: { ...project, version: from + 1, steps: [...((project.steps as number[]) ?? []), from] } }) }) as unknown as StorageMigration;
	const project = await runMigrations({ migrations: [step(3), step(1), step(2)], projectId: "p", project: { version: 2 } });
	expect(project).toEqual({ version: 4, steps: [2, 3] });
});

describe("versions in words", () => {
	test("are grouped by day, newest first", () => {
		const groups = groupByDay({ versions: [version(now), version(now - HOUR), version(now - 20 * HOUR), version(now - 60 * HOUR)], now });
		expect(groups.map(({ day, versions }) => [day.replace(/,.*| .*/, ""), versions.length])).toEqual([["Today", 2], ["Yesterday", 1], [expect.any(String), 1]]);
	});

	test("say why they were kept, or their name", () => {
		expect(describeReason({ reason: "agent" })).toBe("Before the agent's changes");
		expect(describeReason({ reason: "named", name: "First cut" })).toBe("First cut");
	});
});
