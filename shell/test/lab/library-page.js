// Runs inside the shader lab window: draws library items and measures them.
(() => {
	const { fxRenderer, effectsRegistry } = window.lab;
	const { effectFromItem, buildDefaults, drawSampleScene, STILL_COLUMNS, STILL_SIZE } = window.packLab;
	const [W, H] = [640, 360];

	const surface = (width, height, draw) => {
		const canvas = new OffscreenCanvas(width, height);
		const context = canvas.getContext("2d", { willReadFrequently: false });
		draw?.(context, width, height);
		return canvas;
	};
	const photo = new Image();
	const ready = new Promise((resolve, reject) => {
		photo.onload = resolve;
		photo.onerror = () => reject(new Error("the sample photo is missing"));
		photo.src = "../../../apps/web/public/effects/preview.jpg";
	});
	const drawPhoto = (context, width, height) => {
		const side = photo.naturalWidth;
		const tall = Math.min(side, (side * height) / width);
		context.drawImage(photo, 0, (side - tall) * 0.3, side, tall, 0, 0, width, height);
	};
	const pictures = new Map();
	const picture = (name, width, height) => {
		const key = `${name}:${width}x${height}`;
		if (!pictures.has(key)) pictures.set(key, surface(width, height, name === "photo" ? drawPhoto : name === "scene" ? drawSampleScene : undefined));
		return pictures.get(key);
	};
	const pixels = (source, width, height) => {
		const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
		context.drawImage(source, 0, 0, width, height);
		return context.getImageData(0, 0, width, height).data;
	};
	/** Mean difference per channel, and the share of pixels that clearly differ. */
	const compare = (a, b) => {
		let total = 0;
		let far = 0;
		for (let i = 0; i < a.length; i += 4) {
			const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
			total += d / 3;
			if (d > 60) far++;
		}
		return { mean: Number((total / (a.length / 4)).toFixed(2)), far: Number((far / (a.length / 4)).toFixed(4)) };
	};
	const stats = (data) => {
		let [light, alpha] = [0, 0];
		for (let i = 0; i < data.length; i += 4) {
			light += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
			alpha += data[i + 3];
		}
		const count = data.length / 4;
		return { light: Number((light / count).toFixed(1)), alpha: Number((alpha / count).toFixed(1)) };
	};
	const side = (name, width, height) => ({ key: `${name}:${width}x${height}`, black: () => picture(name, width, height), white: null });

	const mix = (item, progress, { width = W, height = H, from = "photo", to = "scene", params } = {}) =>
		fxRenderer.transition({
			item,
			params: params ?? item.sample ?? {},
			progress,
			time: progress * 0.8,
			width,
			height,
			from: from && side(from, width, height),
			to: to && side(to, width, height),
		});
	const apply = (item, { width = W, height = H, source = "photo", params, time = 0.8 } = {}) =>
		fxRenderer.apply({
			source: typeof source === "string" ? picture(source, width, height) : source,
			width,
			height,
			effects: [{ type: item.type, params: { ...buildDefaults(item.params), ...item.sample, ...params }, time, ...(item.lut ? {} : { trial: item }) }],
		});

	const compile = (item) => {
		const started = performance.now();
		const error = fxRenderer.compileError(item);
		return { error, ms: Math.round(performance.now() - started) };
	};
	/** A real 1080p frame, counted until the GPU has finished it. */
	const cost = (draw) => {
		const probe = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
		const once = (step) => {
			const started = performance.now();
			probe.drawImage(draw(step), 0, 0, 1, 1);
			probe.getImageData(0, 0, 1, 1);
			return performance.now() - started;
		};
		once(0);
		return Number(Math.min(once(1), once(2), once(3)).toFixed(1));
	};

	const readout = (draw) => pixels(draw, W, H);

	const checkTransition = (item) => {
		const { error, ms } = compile(item);
		if (error) return { type: item.type, name: item.name, error };
		const [a, b] = [pixels(picture("photo", W, H), W, H), pixels(picture("scene", W, H), W, H)];
		const start = readout(mix(item, 0));
		const end = readout(mix(item, 1));
		const middle = readout(mix(item, item.preview ?? 0.5));
		const steps = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9].map((p) => stats(readout(mix(item, p))));
		const again = readout(mix(item, item.preview ?? 0.5));
		const alone = { arrive0: stats(readout(mix(item, 0, { from: null }))).alpha, arrive1: stats(readout(mix(item, 1, { from: null }))).alpha, leave0: stats(readout(mix(item, 0, { to: null }))).alpha, leave1: stats(readout(mix(item, 1, { to: null }))).alpha };
		return {
			type: item.type,
			name: item.name,
			compileMs: ms,
			start: compare(start, a),
			end: compare(end, b),
			fromA: compare(middle, a).mean,
			fromB: compare(middle, b).mean,
			darkest: Math.min(...steps.map((step) => step.light)),
			alpha: Math.min(...steps.map((step) => step.alpha)),
			repeat: compare(middle, again).mean,
			alone,
			frameMs: cost((step) => mix(item, 0.4 + step * 0.07, { width: 1920, height: 1080 })),
		};
	};

	const checkEffect = (item) => {
		const { error, ms } = compile(item);
		if (error) return { type: item.type, name: item.name, error };
		const original = pixels(picture("photo", W, H), W, H);
		const shown = readout(apply(item));
		const plain = readout(apply(item, { params: buildDefaults(item.params) }));
		const later = readout(apply(item, { time: 2.6 }));
		const again = readout(apply(item));
		const empty = stats(readout(apply(item, { source: "empty" }))).alpha;
		// Every slider at both ends: nothing may turn into a black hole.
		const ends = ["min", "max"].map((end) => {
			const params = Object.fromEntries(item.params.filter((param) => param.type === "number" && param.key !== "pack_opacity").map((param) => [param.key, param[end]]));
			return stats(readout(apply(item, { params })));
		});
		return {
			type: item.type,
			name: item.name,
			compileMs: ms,
			change: compare(shown, original).mean,
			plain: compare(plain, original).mean,
			moves: compare(shown, later).mean,
			repeat: compare(shown, again).mean,
			light: stats(shown).light,
			alpha: stats(shown).alpha,
			empty,
			ends: ends.map((end) => [end.light, end.alpha]),
			frameMs: cost((step) => apply(item, { width: 1920, height: 1080, time: 0.5 + step * 0.1 })),
		};
	};

	const toUrl = async (canvas, type = "image/png", quality) => {
		const blob = await canvas.convertToBlob({ type, quality });
		return new Promise((resolve) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.readAsDataURL(blob);
		});
	};

	/** Rows of frames with names, to judge by eye. */
	const sheet = async (items, { columns = 3, cell = [150, 84], frames }) => {
		const width = frames.length * (cell[0] + 2) + 12;
		const rowHeight = cell[1] + 18;
		const canvas = surface(width * columns, Math.ceil(items.length / columns) * rowHeight);
		const context = canvas.getContext("2d");
		context.fillStyle = "#23272e";
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.font = "13px Segoe UI";
		for (const [index, item] of items.entries()) {
			const [x, y] = [(index % columns) * width, Math.floor(index / columns) * rowHeight];
			context.fillStyle = "#ffffff";
			context.fillText(`${item.name}  [${item.type}]`, x + 2, y + 13);
			for (const [at, frame] of frames.entries()) {
				const out = item.kind === "transition" ? mix(item, frame) : apply(item, frame);
				context.fillStyle = (at + index) % 2 ? "#5a6270" : "#525a68";
				context.fillRect(x + at * (cell[0] + 2), y + 17, cell[0], cell[1]);
				if (out) context.drawImage(out, x + at * (cell[0] + 2), y + 17, cell[0], cell[1]);
			}
		}
		return toUrl(canvas);
	};

	/** The gallery's still pictures, drawn large and scaled down so details survive. */
	const sprites = async (items) => {
		const big = STILL_SIZE * 3;
		const canvas = surface(STILL_COLUMNS * STILL_SIZE, Math.ceil(items.length / STILL_COLUMNS) * STILL_SIZE);
		const context = canvas.getContext("2d");
		context.imageSmoothingQuality = "high";
		for (const [index, item] of items.entries()) {
			const out = item.kind === "transition" ? mix(item, item.preview ?? 0.5, { width: big, height: big }) : apply(item, { width: big, height: big });
			const [x, y] = [(index % STILL_COLUMNS) * STILL_SIZE, Math.floor(index / STILL_COLUMNS) * STILL_SIZE];
			context.fillStyle = "#101317";
			context.fillRect(x, y, STILL_SIZE, STILL_SIZE);
			context.drawImage(out, x, y, STILL_SIZE, STILL_SIZE);
		}
		return toUrl(canvas, "image/webp", 0.82);
	};

	window.libraryLab = { ready, checkTransition, checkEffect, sheet, sprites, mix, apply };
	void effectsRegistry;
	void effectFromItem;
})();
