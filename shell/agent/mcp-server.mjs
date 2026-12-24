#!/usr/bin/env node
// MCP server: lets Claude Code, Claude Desktop, Codex, Cursor and other agents
// edit the timeline of the running AS: TIMELINE app.

import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { announce, callTool } from "./client.mjs";
import { callingAgent } from "./connect.mjs";
import { tools } from "./manifest.mjs";
import { describeWorkflow, workflows } from "./workflows.mjs";

const instructions = [
	"Edits videos in the AS: TIMELINE desktop app. Changes appear live and can be undone.",
	"Start with get_status, then create_project or open_project. Import files with import_media, place them with add_clip, and read get_timeline for ids. All times are in seconds.",
	"You can see and hear the edit: watch_video shows a stretch of time as one sheet of timed frames, listen describes the sound (levels, beats, silences, speech) with a spectrogram. Use them before cutting and again after, not just get_timeline.",
	"capture_frame gives one full-size frame. Check the result before export_video.",
	"Use edit_many for two or more edits you know in advance: it is faster and one undo step.",
	"For a whole job (a first cut, cleaning up speech, highlights, cutting to music, captions, notes) read get_workflow first: it says how an editor does it with these tools.",
	"When the person asks you to listen to the editor, call wait_for_message: it returns what they type in the editor's chat. Do it, answer with say, and call it again.",
].join(" ");

const WISH = { type: "object", properties: { wish: { type: "string", description: "What you want, in your own words. For example: 30 seconds, for Instagram." } } };

/** Pictures and sound go to the model as such; the rest is text. */
function toContent(result) {
	const { base64, mimeType, media = [], ...details } = result ?? {};
	const items = base64 ? [{ base64, mimeType }, ...media] : media;
	return [
		...items.map((item) => ({
			type: item.mimeType.startsWith("audio/") ? "audio" : "image",
			data: item.base64,
			mimeType: item.mimeType,
		})),
		{ type: "text", text: JSON.stringify(details, null, items.length > 0 ? 0 : 2) },
	];
}

const names = { "claude-code": "Claude Code", "codex-mcp-client": "Codex", "claude-ai": "Claude", "cursor-vscode": "Cursor" };
let client = callingAgent() ?? { id: "agent", name: "An AI agent" };
let stopAnnouncing = null;

serveStdio(() => {
	const server = new McpServer({ name: "as-timeline", version: "1.0.0" }, { instructions });
	server.server.oninitialized = () => {
		const info = server.server.getClientVersion();
		if (info?.name) client = { id: info.name, name: names[info.name] ?? info.title ?? info.name };
		stopAnnouncing?.();
		stopAnnouncing = announce(client);
	};
	for (const workflow of workflows) {
		server.registerPrompt(
			workflow.name,
			{ title: workflow.title, description: workflow.description, argsSchema: fromJsonSchema(WISH) },
			({ wish }) => ({ messages: [{ role: "user", content: { type: "text", text: describeWorkflow(workflow, wish) } }] }),
		);
	}
	for (const tool of tools) {
		server.registerTool(
			tool.name,
			{
				description: tool.description,
				inputSchema: fromJsonSchema(tool.inputSchema),
				annotations: {
					readOnlyHint: Boolean(tool.readOnly),
					destructiveHint: Boolean(tool.destructive),
					openWorldHint: false,
				},
			},
			async (args) => {
				try {
					stopAnnouncing ??= announce(client);
					return { content: toContent(await callTool(tool.name, args, client)) };
				} catch (error) {
					return { isError: true, content: [{ type: "text", text: error.message }] };
				}
			},
		);
	}
	return server;
});
