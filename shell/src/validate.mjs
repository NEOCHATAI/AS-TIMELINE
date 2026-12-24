// Checks agent arguments against the subset of JSON Schema the manifest uses.
// The app validates here itself so no client (MCP, CLI or hand-written) is
// trusted to have done it.

export function validate(schema, value, at = "arguments") {
	const fail = (message) => {
		throw new Error(`${at} ${message}`);
	};
	const kind = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;

	if (schema.anyOf) {
		const problems = [];
		for (const option of schema.anyOf) {
			try {
				return validate(option, value, at);
			} catch (error) {
				// The option of the right type says what is really wrong.
				if (option.type === kind) problems.unshift(error);
				else problems.push(error);
			}
		}
		throw problems[0];
	}

	if (schema.type === "integer") {
		if (!Number.isInteger(value)) fail("must be a whole number");
	} else if (schema.type === "number") {
		if (kind !== "number" || !Number.isFinite(value)) fail("must be a number");
	} else if (schema.type && kind !== schema.type) {
		fail(`must be of type ${schema.type}`);
	}

	if (schema.enum && !schema.enum.includes(value)) fail(`must be one of ${schema.enum.join(", ")}`);
	if (schema.minimum !== undefined && value < schema.minimum) fail(`must be at least ${schema.minimum}`);
	if (schema.maximum !== undefined && value > schema.maximum) fail(`must be at most ${schema.maximum}`);
	if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
		fail(`must be greater than ${schema.exclusiveMinimum}`);
	}
	if (schema.minLength !== undefined && value.length < schema.minLength) fail("must not be empty");

	if (schema.type === "array") {
		if (schema.minItems !== undefined && value.length < schema.minItems) {
			fail(`needs at least ${schema.minItems} item(s)`);
		}
		if (schema.maxItems !== undefined && value.length > schema.maxItems) {
			fail(`allows at most ${schema.maxItems} items`);
		}
		value.forEach((item, index) => validate(schema.items, item, `${at}[${index}]`));
	}

	if (schema.type === "object" && schema.properties) {
		for (const key of schema.required ?? []) {
			if (value[key] === undefined) fail(`is missing "${key}"`);
		}
		for (const [key, entry] of Object.entries(value)) {
			if (!Object.hasOwn(schema.properties, key)) {
				if (schema.additionalProperties === false) fail(`has an unknown property "${key}"`);
				continue;
			}
			validate(schema.properties[key], entry, `${at}.${key}`);
		}
	}
	return value;
}
