## What this changes

<!-- One or two sentences, and why. -->

## Checked

- [ ] `bunx tsc --noEmit` in `apps/web` passes
- [ ] Unit tests pass (`bun test src/effects src/preview src/actions`)
- [ ] Effects: `node shell/test/shader-lab.mjs` passes, with a check for what changed
- [ ] UI or timeline: the matching `shell/test/e2e-*.mjs` passes
- [ ] Docs regenerated if effects or agent tools changed (`node shell/test/shader-lab.mjs --docs`)
