import { type GifSize, GifWriter } from "./gif-writer";

export type GifRequest =
	| { kind: "open"; size: GifSize }
	| { kind: "add"; pixels: Uint8ClampedArray<ArrayBuffer>; at: number }
	| { kind: "finish"; until: number };

export type GifResponse = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; error: string };

let writer: GifWriter | null = null;

function answer(request: GifRequest): Uint8Array<ArrayBuffer> {
	if (request.kind === "open") {
		writer = new GifWriter(request.size);
		return new Uint8Array();
	}
	if (!writer) throw new Error("The GIF wasn't started.");
	return request.kind === "add" ? writer.add(request) : writer.finish(request);
}

self.onmessage = ({ data }: MessageEvent<GifRequest>) => {
	try {
		const bytes = answer(data);
		self.postMessage({ ok: true, bytes } satisfies GifResponse, { transfer: [bytes.buffer] });
	} catch (error) {
		self.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies GifResponse);
	}
};
