import type { StreamTargetChunk } from "mediabunny";
import type { AsHost } from "@/agent/host";

/** Sends an export to the desktop app piece by piece as it renders. */
export function createFileDestination({ host, token }: { host: AsHost; token: string }): WritableStream<StreamTargetChunk> {
	return new WritableStream({
		async write({ data, position }) {
			const isWhole = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
			await host.export.write(token, isWhole ? data.buffer : data.slice().buffer, position);
		},
	});
}
