import { stockHost } from "./host";

const AT_ONCE = 6;
const KEPT = 400;

const pictures = new Map<string, Promise<string | null>>();
const waiting: Array<() => void> = [];
let running = 0;

async function takeTurn<T>(work: () => Promise<T>): Promise<T> {
	if (running >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
	running += 1;
	try {
		return await work();
	} finally {
		running -= 1;
		waiting.shift()?.();
	}
}

async function fetchPicture(url: string): Promise<string | null> {
	const picture = await stockHost()?.picture(url);
	return picture ? URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })) : null;
}

/** Address of a small picture that the page may show. A few at a time, and each only once. */
export function stockPicture({ url }: { url: string }): Promise<string | null> {
	const known = pictures.get(url);
	if (known) return known;
	const picture = takeTurn(() => fetchPicture(url)).catch(() => null);
	pictures.set(url, picture);
	if (pictures.size > KEPT) {
		const [oldest, dropped] = [...pictures][0];
		pictures.delete(oldest);
		void dropped.then((address) => address && URL.revokeObjectURL(address));
	}
	return picture;
}
