// A network of three steps, written by hand in the ONNX format: it answers
// how bright each pixel is. Lets a test cut bright things out without
// downloading a real model.

const varint = (value) => {
	const bytes = [];
	let rest = BigInt.asUintN(64, BigInt(value));
	do {
		const byte = Number(rest & 127n);
		rest >>= 7n;
		bytes.push(rest > 0n ? byte | 128 : byte);
	} while (rest > 0n);
	return Buffer.from(bytes);
};
const number = (field, value) => Buffer.concat([varint(field << 3), varint(value)]);
const bytes = (field, value) => {
	const data = Buffer.isBuffer(value) ? value : Buffer.from(value);
	return Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
};
const message = (field, ...parts) => bytes(field, Buffer.concat(parts));

const FLOAT = 1;
const picture = (field, name, channels) =>
	message(
		field,
		bytes(1, name),
		message(
			2,
			message(
				1,
				number(1, FLOAT),
				message(2, message(1, number(1, 1)), message(1, number(1, channels)), message(1, bytes(2, "height")), message(1, bytes(2, "width"))),
			),
		),
	);
const constant = (name, value) => {
	const raw = Buffer.alloc(4);
	raw.writeFloatLE(value);
	return message(5, number(2, FLOAT), bytes(8, name), bytes(9, raw));
};
const node = (type, inputs, output, ...attributes) =>
	message(1, ...inputs.map((name) => bytes(1, name)), bytes(2, output), bytes(3, `${type}-${output}`), bytes(4, type), ...attributes);

const [INT, INTS] = [2, 7];

/** `offset` and `scale` turn the mean of the three colours into the answer. */
export function tinyModel({ input = "input", output = "output", scale = 0.5, offset = 0.5 } = {}) {
	const graph = message(
		7,
		node("ReduceMean", [input], "mean", message(5, bytes(1, "axes"), number(8, 1), number(20, INTS)), message(5, bytes(1, "keepdims"), number(3, 1), number(20, INT))),
		node("Mul", ["mean", "scale"], "scaled"),
		node("Add", ["scaled", "offset"], output),
		bytes(2, "brightness"),
		constant("scale", scale),
		constant("offset", offset),
		picture(11, input, 3),
		picture(12, output, 1),
	);
	return Buffer.concat([number(1, 8), graph, message(8, number(2, 13))]);
}
