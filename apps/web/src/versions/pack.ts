// A project as a small packed file.

const through = (blob: Blob, stream: CompressionStream | DecompressionStream) =>
	new Response(blob.stream().pipeThrough(stream as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>));

export const pack = (value: unknown): Promise<Blob> =>
	through(new Blob([JSON.stringify(value)]), new CompressionStream("gzip")).blob();

export async function unpack(blob: Blob): Promise<unknown> {
	return JSON.parse(await through(blob, new DecompressionStream("gzip")).text());
}
