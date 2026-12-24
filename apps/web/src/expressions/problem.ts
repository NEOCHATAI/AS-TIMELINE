/** What is wrong with a formula, in words a person can act on. */
export interface ExpressionProblem {
	message: string;
	/** Index of the first wrong character. */
	at: number;
}

/** Only used while reading a formula; it never leaves this folder. */
export class ExpressionError extends Error {
	readonly at: number;
	readonly hint: string;

	constructor({ message, at, hint = "" }: { message: string; at: number; hint?: string }) {
		super(message);
		this.name = "ExpressionError";
		this.at = at;
		this.hint = hint;
	}
}

function describePlace({ source, at }: { source: string; at: number }): string {
	if (at >= source.trimEnd().length) return "at the end";
	const before = source.slice(0, at).split("\n");
	const character = before[before.length - 1].length + 1;
	return source.trim().includes("\n") ? `line ${before.length}, character ${character}` : `character ${character}`;
}

export function toProblem({ error, source }: { error: unknown; source: string }): ExpressionProblem {
	if (!(error instanceof ExpressionError)) {
		return { message: "This formula can't be read.", at: 0 };
	}
	const { message, at, hint } = error;
	return { message: `${message} (${describePlace({ source, at })}).${hint ? ` ${hint}` : ""}`, at };
}
