import { expect, test } from "bun:test";
import { explainMicrophoneError } from "../problems";

test("each reason has its own message", () => {
	const explain = (errorName: string) => explainMicrophoneError({ errorName, access: "granted", isMac: false });
	expect(explain("NotFoundError").title).toBe("No microphone found");
	expect(explain("NotAllowedError").title).toBe("The microphone isn't allowed");
	expect(explain("NotReadableError").help).toContain("Another app");
	expect(explain("SomethingNew").title).toBe("The microphone didn't open");
	expect(explain("NotFoundError").isBlockedBySystem).toBe(false);
});

test("the system's own switch is named, whatever the browser says", () => {
	for (const errorName of ["NotAllowedError", "NotReadableError", "NotFoundError"]) {
		const windows = explainMicrophoneError({ errorName, access: "denied", isMac: false });
		expect(windows.title).toContain("Windows");
		expect(windows.isBlockedBySystem).toBe(true);
		expect(explainMicrophoneError({ errorName, access: "restricted", isMac: true }).title).toContain("macOS");
	}
});
