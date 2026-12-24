# Contributing

Thanks for helping. This is a young project, so small, well-tested changes are the easiest to merge.

## Set up

You need Windows 10/11 or a Mac, a current Node.js (developed on 24), [Bun](https://bun.sh), and `ffmpeg` on your PATH (the end-to-end tests make their own test videos). The end-to-end tests are written on Windows; reports from Macs are especially welcome.

```powershell
bun install
npm --prefix shell ci
```

Build once with `node shell/scripts/build.mjs`. While the installed app is open, build into a side folder instead so you don't overwrite it:

```powershell
$env:AS_TIMELINE_BUILD_OUT = "$PWD\..\.cache\release-next"; node shell/scripts/build.mjs
```

Builds are heavy. Type-check (`bunx tsc --noEmit` in `apps/web`) and run the unit tests first so you only build once.

## Before you open a pull request

1. `bunx tsc --noEmit` in `apps/web` passes.
2. `bun test` in `apps/web` and `npm test` in `shell` pass. Don't replace a whole module or a global such as `performance` in a test without putting it back: the other tests run in the same process.
3. If you touched an effect: `node shell/test/shader-lab.mjs` passes. It compiles every shader and checks the maths (identity, exposure, curves, LUTs, keying...). Add a check for what you changed.
4. If you touched the UI or the timeline: run the matching end-to-end test (`shell/test/e2e-*.mjs`). They open the app off-screen. To test against a dev server instead of a build, run `bunx next dev -p 3111` in `apps/web` and set `AS_TIMELINE_DEV_URL=http://127.0.0.1:3111`; to test a packaged app, add `--packaged "<path to the exe>"`.
5. If you added or changed an effect or an agent tool, regenerate the docs: `node shell/test/shader-lab.mjs --docs` rewrites `docs/effects.md`, `node shell/scripts/tool-docs.mjs` rewrites `docs/agent-tools.md`.

## Adding an effect

Effects are short GLSL functions. See `apps/web/src/effects/definitions/gpu-filters.ts` and `gpu-color.ts` for examples, and `gpu-helpers.ts` for the helper: you list the settings, and each is available in your shader as `p_<key>`.

- Sizes are in pixels of a 1080-high picture (`px1080()`), so a look is the same at any resolution.
- Work in straight (not premultiplied) colour; return `vec4(colour, alpha)`.
- An effect that does nothing at its defaults should say `neutral: true` and give a `sample` so it has a thumbnail and a test.
- Up to 24 numbers per effect, and up to 3 passes (`passes: 2` runs the shader twice; `u_pass` tells you which, `orig(uv)` reads the picture from before the first pass).

## Adding an agent tool

Describe it in `shell/agent/manifest.mjs` (name, description, arguments) and write its handler in one of the `*-tools.ts` files in `apps/web/src/agent`. The MCP server, the command line and the checks on arguments all read the manifest. A unit test fails when one side is missing.

## Ground rules

- Keep it local-first: no telemetry, no accounts, no network calls beyond what the README lists.
- Don't add code you can't license under MIT, and don't copy from commercial editors or their plug-ins.
- Be kind in issues and reviews.
