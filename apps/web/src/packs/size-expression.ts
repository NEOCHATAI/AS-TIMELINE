// The little sums ISF files use to size their buffers: "floor($WIDTH/4.0)".
// Worked out by hand, never run as code.

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
	floor: Math.floor,
	ceil: Math.ceil,
	round: Math.round,
	abs: Math.abs,
	sqrt: Math.sqrt,
	min: Math.min,
	max: Math.max,
	pow: Math.pow,
	mod: (a, b) => a - b * Math.floor(a / b),
};

export const MAX_BUFFER = 4096;

/** The value of a sum, or null when it can't be read. */
export function evaluateSize(expression: string, variables: Readonly<Record<string, number>>): number | null {
	const tokens = expression.match(/\$?[A-Za-z_]\w*|\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|\S/gi) ?? [];
	let at = 0;
	let depth = 0;
	const fail = () => {
		throw new Error("unreadable");
	};
	const primary = (): number => {
		if (++depth > 200) fail();
		const token = tokens[at++];
		if (token === undefined) return fail() as never;
		if (token === "-") return -primary();
		if (token === "+") return primary();
		if (token === "(") {
			const value = sum();
			if (tokens[at++] !== ")") fail();
			return value;
		}
		if (/^[\d.]/.test(token)) return Number(token);
		if (tokens[at] === "(" && Object.hasOwn(FUNCTIONS, token)) {
			at++;
			const args = [sum()];
			while (tokens[at] === ",") {
				at++;
				args.push(sum());
			}
			if (tokens[at++] !== ")") fail();
			return FUNCTIONS[token](...args);
		}
		const name = token.replace(/^\$/, "");
		return Object.hasOwn(variables, name) ? variables[name] : (fail() as never);
	};
	const product = (): number => {
		let value = primary();
		while (tokens[at] === "*" || tokens[at] === "/") value = tokens[at++] === "*" ? value * primary() : value / primary();
		return value;
	};
	const sum = (): number => {
		let value = product();
		while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? value + product() : value - product();
		return value;
	};
	try {
		const value = sum();
		return at === tokens.length && Number.isFinite(value) ? value : null;
	} catch {
		return null;
	}
}

/** One side of a buffer in whole pixels, always something the GPU can make. */
export function sizeOf(
	expression: string | undefined,
	fallback: number,
	width: number,
	height: number,
	settings: Readonly<Record<string, unknown>>,
): number {
	if (!expression) return fallback;
	const variables: Record<string, number> = { WIDTH: width, HEIGHT: height };
	for (const [key, value] of Object.entries(settings)) {
		const number = Number(value);
		if (Number.isFinite(number)) variables[key] = number;
	}
	const value = evaluateSize(expression, variables);
	return Math.min(MAX_BUFFER, Math.max(1, Math.floor(value ?? fallback)));
}
