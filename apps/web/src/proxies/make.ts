import { ALL_FORMATS, BlobSource, Conversion, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, StreamTarget } from "mediabunny";
import { proxySize } from "./choose";

const BITRATE = 4e6;

interface ProxyJob {
	file: File;
	/** Written as it is made: a long film wouldn't fit in memory. Closed at the end, also after a stop. */
	stream: FileSystemWritableFileStream;
	signal: AbortSignal;
	onProgress: (share: number) => void;
}

/** A small copy without sound, with the same frames at the same times. */
export async function makeProxy({ file, stream, signal, onProgress }: ProxyJob): Promise<void> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const size = proxySize({ width: track.displayWidth, height: track.displayHeight });
		const codec = await getFirstEncodableVideoCodec(["avc", "vp9"], { ...size, bitrate: BITRATE });
		if (!codec) throw new Error("This computer can't make light copies.");
		const output = new Output({ format: new Mp4OutputFormat(), target: new StreamTarget(stream, { chunked: true }) });
		const conversion = await Conversion.init({
			input,
			output,
			// Counted from the file's 0, whenever its first frame is.
			trim: { start: 0 },
			// A full picture twice a second makes jumping around quick.
			video: { ...size, fit: "fill", codec, bitrate: BITRATE, keyFrameInterval: 0.5, forceTranscode: true },
			audio: { discard: true },
			showWarnings: false,
		});
		conversion.onProgress = onProgress;
		const stop = () => void conversion.cancel();
		signal.throwIfAborted();
		signal.addEventListener("abort", stop, { once: true });
		try {
			await conversion.execute();
		} catch (error) {
			// Only then is the file let go of.
			await output.cancel().catch(() => {});
			throw error;
		} finally {
			signal.removeEventListener("abort", stop);
		}
		signal.throwIfAborted();
	} finally {
		input.dispose();
	}
}
