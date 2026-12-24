// Writes docs/agent-tools.md from the list of tools agents get.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tools } from "../agent/manifest.mjs";

const note = ({ readOnly, destructive }) => (readOnly ? " (read only)" : destructive ? " (deletes)" : "");
const cell = (text) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
const rows = tools.map((tool) => `| \`${tool.name}\`${note(tool)} | ${cell(tool.description)} |`);

writeFileSync(
	fileURLToPath(new URL("../../docs/agent-tools.md", import.meta.url)),
	`# Agent tools

${tools.length} tools. \`node shell/scripts/tool-docs.mjs\` writes this page from \`shell/agent/manifest.mjs\`, the same list the MCP server and the command line use.

Connect an agent as described in the [README](../README.md#let-an-ai-agent-edit). Every edit shows up live in the timeline and can be undone.

| Tool | What it does |
| --- | --- |
${rows.join("\n")}

Seeing and hearing: \`watch_video\`, \`watch_media\`, \`capture_frame\` and \`look_at_app\` return pictures. \`listen\` returns loudness, tempo, silences and spectrum pictures, and the sound itself for models that accept audio. \`transcribe\` returns the words with their times.
`,
);
console.log(`docs/agent-tools.md: ${tools.length} tools`);
