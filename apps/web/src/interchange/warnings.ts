// Collects what a conversion had to leave out, as sentences for the user.

export function plural(count: number, one: string, many = `${one}s`): string {
	return `${count} ${count === 1 ? one : many}`;
}

export const wasWere = (count: number) => (count === 1 ? "was" : "were");

interface Tally {
	count: number;
	names: Set<string>;
	describe: (args: { count: number; names: string }) => string;
}

export class Warnings {
	private sentences: string[] = [];
	private tallies = new Map<string, Tally>();

	add(sentence: string): void {
		if (!this.sentences.includes(sentence)) this.sentences.push(sentence);
	}

	/** Counts one more of the same problem; reported once, with the total. */
	count({
		key,
		name,
		describe,
	}: {
		key: string;
		name?: string;
		describe: Tally["describe"];
	}): void {
		const tally = this.tallies.get(key) ?? {
			count: 0,
			names: new Set<string>(),
			describe,
		};
		tally.count++;
		if (name) tally.names.add(name);
		this.tallies.set(key, tally);
	}

	list(): string[] {
		const counted = [...this.tallies.values()].map(({ count, names, describe }) => {
			const all = [...names];
			const shown = all.slice(0, 4).join(", ");
			return describe({
				count,
				names: all.length > 4 ? `${shown} and ${all.length - 4} more` : shown,
			});
		});
		return [...this.sentences, ...counted];
	}
}
