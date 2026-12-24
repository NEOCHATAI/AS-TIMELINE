import { expect, test } from "bun:test";
import { SoundBuffer } from "../sound-buffer";
import { buildWav, toInt16 } from "../wav";

const text = (view: DataView, offset: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)));

test("samples are rounded to 16 bits and never wrap around", () => {
	expect([...toInt16({ samples: new Float32Array([0, 1, -1, 2, -2, 0.5]) })]).toEqual([0, 32_767, -32_767, 32_767, -32_767, 16_384]);
});

test("a WAV holds exactly the chosen part of a recording", async () => {
	const buffer = new SoundBuffer();
	buffer.add({ samples: new Float32Array([0.1, 0.2, 0.3]) });
	buffer.add({ samples: new Float32Array([0.4, 0.5]) });
	expect(buffer.frames).toBe(5);

	const wav = buildWav({ sound: buffer.toBlob(), sampleRate: 44_100, skipFrames: 1, frames: 3 });
	const view = new DataView(await wav.arrayBuffer());
	expect(view.byteLength).toBe(44 + 6);
	expect([text(view, 0), text(view, 8), text(view, 12), text(view, 36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
	expect(view.getUint32(4, true)).toBe(view.byteLength - 8);
	expect(view.getUint16(22, true)).toBe(1);
	expect(view.getUint32(24, true)).toBe(44_100);
	expect(view.getUint32(28, true)).toBe(88_200);
	expect(view.getUint32(40, true)).toBe(6);
	expect([0, 1, 2].map((i) => Math.round((view.getInt16(44 + i * 2, true) / 32_767) * 10))).toEqual([2, 3, 4]);
});

test("sound keeps its order when it is packed along the way", async () => {
	const buffer = new SoundBuffer();
	const block = 100_000;
	for (let i = 0; i < 12; i++) buffer.add({ samples: new Float32Array(block).fill(i / 100) });
	const samples = new Int16Array(await buffer.toBlob().arrayBuffer());
	expect(samples.length).toBe(12 * block);
	for (let i = 0; i < 12; i++) expect(samples[i * block]).toBe(Math.round((i / 100) * 32_767));
});
