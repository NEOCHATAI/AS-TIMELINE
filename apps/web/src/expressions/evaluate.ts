import { type CompiledExpression, parseExpression } from "./parser";
import { type ExpressionProblem, toProblem } from "./problem";
import type { ExpressionScope } from "./scope";

type ReadExpression =
	| { run: CompiledExpression; problem: null }
	| { run: null; problem: ExpressionProblem };

/** Typing a formula leaves every half-typed version behind, so the oldest go. */
const MAX_CACHED = 300;
const cache = new Map<string, ReadExpression>();

function readExpression({ source }: { source: string }): ReadExpression {
	const known = cache.get(source);
	if (known) return known;
	let read: ReadExpression;
	try {
		read = { run: parseExpression({ source }), problem: null };
	} catch (error) {
		read = { run: null, problem: toProblem({ error, source }) };
	}
	const oldest = cache.size >= MAX_CACHED ? cache.keys().next().value : undefined;
	if (oldest !== undefined) cache.delete(oldest);
	cache.set(source, read);
	return read;
}

/** What is wrong with a formula, or null when it can be used. */
export function findExpressionProblem({ expression }: { expression: string }): ExpressionProblem | null {
	return readExpression({ source: expression }).problem;
}

/** The formula's number at one moment. A broken formula, or one without an answer, leaves the setting as it is. */
export function evaluateExpression({
	expression,
	scope,
}: {
	expression: string;
	scope: ExpressionScope;
}): number {
	const { run } = readExpression({ source: expression });
	if (!run) return scope.value;
	const result = run(scope);
	return Number.isFinite(result) ? result : scope.value;
}
