/** Why a version was kept. */
export type VersionReason = "opened" | "auto" | "named" | "agent" | "restore";

export interface VersionInfo {
	id: string;
	/** Milliseconds since 1970. */
	at: number;
	reason: VersionReason;
	/** What the person called it. */
	name?: string;
	/** Length of the main timeline, in media time. */
	duration: number;
	clips: number;
}

export interface StoredVersion extends VersionInfo {
	/** The project as JSON, packed with gzip. */
	data: Blob;
}
