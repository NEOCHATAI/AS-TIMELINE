// Stable identity key for CanvasImageSource. Using a WeakMap → counter keeps
// hash string length bounded and avoids holding sources alive.
const identityKeys = new WeakMap<object, number>();
let nextIdentity = 1;
export function identityKey(source: CanvasImageSource): string {
	if (typeof source !== "object" || source === null) return "@?";
	let key = identityKeys.get(source);
	if (key === undefined) {
		key = nextIdentity++;
		identityKeys.set(source, key);
	}
	return `@${key}`;
}
