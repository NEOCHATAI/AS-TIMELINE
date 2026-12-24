// Static export can't enumerate project ids, so the editor takes one as a query.
export const PROJECTS_HREF = "/projects/";

export function editorHref(projectId: string): string {
	return `/editor/?project=${encodeURIComponent(projectId)}`;
}
