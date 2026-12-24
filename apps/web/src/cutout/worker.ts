// Finds the subject in every frame of a stretch of video, or in one picture,
// away from the page so editing goes on. A video's answer is a small film.

import { AutoModel, env, type PreTrainedModel, Tensor } from "@huggingface/transformers";
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, CanvasSource, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output } from "mediabunny";
import { type CutoutModel, getCutoutModel, modelSize } from "./models";
import { toGrey, toPlanes, toShares, withoutFlicker } from "./pixels";
import type { CutoutModelId } from "./types";

export type CutoutRequest =
	| { type: "video"; model: CutoutModelId; file: File; from: number; to: number }
	| { type: "picture"; model: CutoutModelId; picture: ImageBitmap };

export type CutoutAnswer =
	| { type: "progress"; stage: "download" | "work"; share: number }
	| { type: "video"; buffer: ArrayBuffer; from: number; to: number }
	| { type: "picture"; matte: ImageBitmap }
	| { type: "error"; message: string };

// The runtime bundled with the app (see scripts/copy-speech-runtime.mjs).
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = `${self.location.origin}/ort/`;

const say = (answer: CutoutAnswer, transfer: Transferable[] = []) => self.postMessage(answer, { transfer });

interface Loaded {
	settings: CutoutModel;
	network: PreTrainedModel;
	isOnCard: boolean;
}
let loaded: Loaded | null = null;

async function load(id: CutoutModelId): Promise<Loaded> {
	if (loaded?.settings.id === id) return loaded;
	await loaded?.network.dispose();
	loaded = null;
	const settings = getCutoutModel(id);
	const open = (device: "webgpu" | "wasm") =>
		AutoModel.from_pretrained(settings.repo, {
			dtype: settings.dtype,
			device,
			progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
				if (info.status !== "progress" || !info.file?.endsWith(".onnx") || !info.total) return;
				say({ type: "progress", stage: "download", share: (info.loaded ?? 0) / info.total });
			},
		});
	const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
	const hasCard = Boolean(await gpu?.requestAdapter().catch(() => null));
	if (hasCard) {
		try {
			loaded = { settings, network: await open("webgpu"), isOnCard: true };
			return loaded;
		} catch (error) {
			console.warn("The graphics card can't run this cut-out:", error);
			if (isNetworkProblem(error)) throw error;
		}
	}
	if (settings.needsGraphicsCard) throw new Error("This cut-out needs a newer graphics card. Try the one for people.");
	loaded = { settings, network: await open("wasm"), isOnCard: false };
	return loaded;
}

const isNetworkProblem = (error: unknown) => error instanceof Error && /fetch|network|locate file/i.test(error.message);

/** Shows pictures to the network, one at a time. */
function createLooker({ settings, network, isOnCard }: Loaded, shape: { width: number; height: number }) {
	// Without the graphics card, a smaller picture keeps the wait bearable.
	const isSmaller = !isOnCard && "short" in settings.size;
	const size = modelSize({ size: isSmaller ? { short: 384, step: 32 } : settings.size, ...shape });
	const context = new OffscreenCanvas(size.width, size.height).getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("No drawing surface.");
	context.imageSmoothingQuality = "high";
	return {
		size,
		async look(picture: CanvasImageSource): Promise<Float32Array> {
			context.fillStyle = "#808080";
			context.fillRect(0, 0, size.width, size.height);
			context.drawImage(picture, 0, 0, size.width, size.height);
			const { data } = context.getImageData(0, 0, size.width, size.height);
			const planes = toPlanes({ rgba: data, mean: settings.mean, deviation: settings.deviation });
			const input = new Tensor("float32", planes, [1, 3, size.height, size.width]);
			const answer = await network({ [settings.input]: input });
			const output: Tensor = answer[settings.output] ?? Object.values(answer)[0];
			const values = output.type === "float32" ? output : output.to("float32");
			const shares = toShares({ values: values.data as Float32Array, isRaw: settings.isRaw });
			for (const tensor of new Set([input, output, values])) tensor.dispose();
			if (shares.length !== size.width * size.height) throw new Error("The cut-out gave a picture of the wrong size.");
			return shares;
		},
	};
}

async function cutVideo({ model, file, from, to }: Extract<CutoutRequest, { type: "video" }>): Promise<void> {
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track || !(await track.canDecode())) throw new Error("This video can't be read.");
		const looker = createLooker(await load(model), { width: track.displayWidth, height: track.displayHeight });
		const { width, height } = looker.size;
		const canvas = new OffscreenCanvas(width, height);
		const context = canvas.getContext("2d");
		if (!context) throw new Error("No drawing surface.");
		const grey = context.createImageData(width, height);

		const bitrate = Math.round(Math.min(8e6, Math.max(1.2e6, width * height * 30 * 0.16)));
		const codec = await getFirstEncodableVideoCodec(["avc", "vp9", "av1"], { width, height, bitrate });
		if (!codec) throw new Error("This computer can't save the cut-out.");
		const target = new BufferTarget();
		const output = new Output({ format: new Mp4OutputFormat(), target });
		// Short stretches between full pictures keep jumping around in it quick.
		const film = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 0.5 });
		output.addVideoTrack(film);
		await output.start();

		type Seen = { shares: Float32Array; time: number; duration: number };
		let start: number | null = null;
		let end = from;
		const write = async ({ time, duration }: Seen, shares: Float32Array) => {
			start ??= time;
			end = time + duration;
			toGrey({ shares, into: grey.data });
			context.putImageData(grey, 0, 0);
			await film.add(time - start, duration);
			say({ type: "progress", stage: "work", share: Math.min(1, Math.max(0, (end - from) / (to - from))) });
		};
		let [before, now]: (Seen | null)[] = [null, null];
		const sink = new CanvasSink(track, { width: width * 2, height: height * 2, fit: "fill", poolSize: 2 });
		for await (const { canvas: frame, timestamp: time, duration } of sink.canvases(from, to)) {
			const after = { shares: await looker.look(frame), time, duration };
			if (now) await write(now, before ? withoutFlicker({ before: before.shares, now: now.shares, after: after.shares }) : now.shares);
			[before, now] = [now, after];
		}
		if (!now) throw new Error("There is no picture in this part of the video.");
		await write(now, now.shares);
		await output.finalize();
		if (!target.buffer || start === null) throw new Error("The cut-out couldn't be saved.");
		say({ type: "video", buffer: target.buffer, from: start, to: end }, [target.buffer]);
	} finally {
		input.dispose();
	}
}

async function cutPicture({ model, picture }: Extract<CutoutRequest, { type: "picture" }>): Promise<void> {
	// A picture's own size isn't copied along with `...`, so it's named here.
	const looker = createLooker(await load(model), { width: picture.width, height: picture.height });
	const { width, height } = looker.size;
	say({ type: "progress", stage: "work", share: 0.3 });
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext("2d");
	if (!context) throw new Error("No drawing surface.");
	const grey = context.createImageData(width, height);
	toGrey({ shares: await looker.look(picture), into: grey.data });
	context.putImageData(grey, 0, 0);
	const matte = canvas.transferToImageBitmap();
	say({ type: "picture", matte }, [matte]);
}

self.onmessage = async ({ data }: MessageEvent<CutoutRequest>) => {
	try {
		await (data.type === "video" ? cutVideo(data) : cutPicture(data));
	} catch (error) {
		console.error("Cut-out failed:", error);
		const message = error instanceof Error ? error.message : String(error);
		say({ type: "error", message: isNetworkProblem(error) ? "The cut-out tool couldn't be downloaded. Check your internet connection and try again." : message });
	}
};
