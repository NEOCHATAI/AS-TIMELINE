# Security policy

## Reporting a vulnerability

Please report security problems **privately**: open the repository's **Security** tab and choose **Report a vulnerability**. Please don't use public issues for them.

Useful to include: what you found, steps to reproduce, and what an attacker could do with it.

## What matters most here

AS: TIMELINE is a local app with an agent interface. The areas we care about most:

- The agent bridge (`shell/src/agent-host.mjs`, `shell/agent/`): anything that lets a page, another local program or an agent do more than the app's switch and path checks allow.
- File import/export path checks (`shell/src/media-paths.mjs`).
- Anything that makes the app contact the network beyond what the README lists.
