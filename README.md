# AS: TIMELINE

**A free, open-source video editor for Windows and Mac: cutting, titles, effects, colour, sound, and an AI agent that can edit with you.**

Everything runs on your machine: no account, no upload, no subscription, no watermark.

![The editor with templates, a speed ramp and the timeline](docs/images/editor.png)

## Download

| | |
| --- | --- |
| **Windows 10/11** | **[Download the installer](../../releases/latest/download/AS-TIMELINE-Windows-setup.exe)** · [portable zip](../../releases/latest/download/AS-TIMELINE-Windows-portable.zip) |
| **Mac with an Apple chip** | [Download](../../releases/latest/download/AS-TIMELINE-Mac-Apple-chip.dmg) |
| **Mac with an Intel chip** | [Download](../../releases/latest/download/AS-TIMELINE-Mac-Intel.dmg) |

- **Windows**: run the setup, or unzip and open `AS TIMELINE.exe`. The app isn't signed with a paid certificate, so SmartScreen may ask: *More info*, *Run anyway*.
- **Mac (Apple chip or Intel)**: open the `.dmg` and drag the app to Applications. It isn't notarised by Apple, so the first time you allow it in *System Settings, Privacy & Security, Open Anyway*. The Mac app is built and packaged automatically and has had far less testing than the Windows one.

## What you get

**One window, three workspaces.** Edit, Colour and Audio (<kbd>Alt</kbd>+<kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd>) show the tools for the job and keep the rest out of the way. Liquid glass in light and dark.

| Colour workspace | Light |
| --- | --- |
| ![Wheels, curves and sliders over the timeline](docs/images/color.png) | ![The editor in light mode](docs/images/editor-light.png) |

**Editing**

- Multi-track timeline with thumbnails of the real frames, snapping, ripple editing, markers and fit-to-window. Only what is on screen is drawn, so long timelines stay smooth.
- **Hover to skim** any moment without moving the playhead, **click to place it**.
- **Edit by text**: see what is said as a script, delete words, and they are gone from picture and sound. Find and cut "um", "uh" and repeats in one step.
- **Slip, slide, roll and ripple** with the mouse, <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> playback, in and out points, and a **source viewer** to pick the good part of a file before it goes on the timeline.
- Freeze frames, replacing a clip's footage while its look stays, linked picture and sound, locked tracks, colour labels, and pasting only the settings you want.
- Split a video wherever its shots change, cut out silences, and put markers on the beat, each in one step.
- **Speed ramps** on a curve you can draw, reverse, and slow motion that makes up the frames in between.
- **Nested timelines**: turn clips into one compound clip, open it, and edit inside. **Multicam**: line cameras up by their sound and switch while it plays.
- **Record your voice** straight onto the timeline, or have a text, titles or captions **read aloud** by the voices of your computer.
- **One click to vertical**: a 9:16, 4:5 or 1:1 copy of the whole timeline in which every clip follows the person or the action, next to the original.
- **Saved versions** of a project to go back to.
- Media folders and search, so big projects stay tidy.
- Light copies of heavy footage keep the preview smooth; the export always uses the originals.
- Every key can be changed; press <kbd>?</kbd> for the list.

**Titles, captions and motion**

- 68 ready-made titles and lower thirds, text looks, text that animates by letter, word or line, text on a curve.
- Captions from speech (the model runs on your computer) with word-by-word styles.
- Move, scale, spin and shake presets for any clip, plus keyframes with a curve editor.
- **Motion tracking**: pin a title or picture to something that moves, or blur it out. **Stabilising** for shaky footage.
- **3D layers and a camera** with depth and background blur.
- **Track mattes**: play a video inside a title or a shape, or cut the shape out of it. **Parenting**: let clips move with another one, or tie several to one invisible controller.
- **Motion blur** like a film camera's, with the shutter angle you choose.
- **Masks** that add, subtract or overlap, with a soft edge you can move, that can hold effects inside them and **keep to something that moves**, such as one face.
- **Formulas** on any setting that can have keyframes (`wiggle`, `loopOut`, `time` and more).
- Lottie animations as clips.

**Cut-outs without a green screen**: keep the people, or the main subject, of a video or photo. It runs on your computer; the model is downloaded the first time you use it.

**Templates and stock**: start from a ready-made template or save your own, and search free video, photos and sound from Wikimedia Commons, NASA and Openverse. The app keeps each file's licence and writes the credits for you.

**153 effects and 186 transitions**

- [59 of our own](docs/effects.md): colour grading, noise and film grain, blur, smooth skin, distort, keying, stylise. Another 94 come from the open ISF collection, and 165 transitions from GL Transitions, with their authors credited in the app.
- They stack in any order on a clip, or on a layer that covers everything below it. Every setting can be keyframed.

**Colour**: wheels, curves, levels, colour ranges, LUTs and film looks, with waveform, RGB parade, vectorscope and histogram. **Auto** colour, white balance from a grey spot you click, **matching a clip to another shot or a picture**, and one grade for every clip cut from the same file.

**Sound**: a mixer with meters, equaliser, compressor, noise reduction, voice presets, music that ducks under speech, and loudness set to the level each platform asks for.

**Export**: `.mp4`, `.mov` and `.webm` video, a `.gif`, a single frame as `.png` or `.jpg`, or only the sound as `.m4a` or `.wav`, using your graphics card where it can. The whole video or just the part you marked.

## Bring what you already have

Drop files on the window, or use **Add media, effects or fonts** in the project menu.

| From | What works |
| --- | --- |
| DaVinci Resolve | LUTs (`.cube`, `.3dl` and others), many `.dctl` effects, timelines as OTIO, XML, FCPXML or EDL |
| Premiere Pro | LUTs, timelines as XML, EDL or OTIO |
| Final Cut Pro | Timelines as FCPXML, LUTs |
| After Effects | Lottie animations exported with Bodymovin, LUTs, fonts, stock footage and overlays |
| Shader sites | ISF filters and transitions, GL Transitions |
| Anywhere | Fonts, SRT, VTT and ASS subtitles, zips with any of these inside |

The cut, clip timing, speed and basic transforms survive a trip between editors; effects belong to the editor that made them, and the app lists what didn't come across. **Files that contain a program for one editor can't run here**: `.ffx`, `.aex`, `.mogrt`, `.drfx`, `.setting` and encrypted `.dctle`. The app says so when you try one.

Going the other way, **Send to another editor** writes OTIO, Premiere XML, FCPXML, EDL and subtitles, and **Save project file** packs a project and its media into one `.astimeline` file.

## Let an AI agent edit

Press **AI agent** in the app (or <kbd>Alt</kbd>+<kbd>A</kbd>), copy the line it shows, and send it to Claude Code, Codex or another agent on the same computer. The line tells the agent how to connect itself.

From then on you can **edit by asking, right inside the editor**. Type in the chat beside the timeline and your agent does it. It knows which clips you have selected, where the playhead is and which part you marked, so *"make this one slower"* just works. You see each thing it does as it does it, you can stop it or add something at any moment, and **Undo all of it** takes a whole answer back in one go. The app has no account and no AI of its own: it's your agent, on your own plan.

The agent can use the timeline, effects, titles, colour, sound and export; **watch** the video as pictures; and **listen** through loudness, tempo, silences, spectrum pictures and a transcript. Whether it hears the sound itself depends on the model: some accept audio, others don't. All 110 tools are in [docs/agent-tools.md](docs/agent-tools.md).

Then ask for things like *"make a vertical edit from the clips in my skate folder, cut it to the beat, add captions, give it a warm film look and export it"*.

It also gets **ready-made recipes** for whole jobs, written the way an editor works: a first cut, cleaning up speech, short clips of the best moments, an edit cut to music, captions, matching colours, a vertical version, and watching the edit to say what drags. In Claude Code they are slash commands, such as `/mcp__as-timeline__rough-cut`.

Limits on purpose: you can turn agent access off in the same place; an existing file is never replaced unless the agent says so; every edit can be undone. Agents you connect can read any media file you can, so only connect agents you trust.

## Shortcuts

| Key | Does |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>B</kbd> or <kbd>S</kbd> | Split at the playhead (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>: every track) |
| <kbd>Q</kbd> / <kbd>W</kbd> | Delete left / right of the playhead |
| <kbd>Del</kbd> / <kbd>Shift</kbd>+<kbd>Del</kbd> | Delete / delete and close the gap |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Undo / redo |
| <kbd>Space</kbd>, <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd> | Play; backwards, pause, forwards (press again to go faster) |
| <kbd>I</kbd> / <kbd>O</kbd> / <kbd>Alt</kbd>+<kbd>X</kbd> | Mark where a part starts / ends / clear the marks |
| <kbd>←</kbd> <kbd>→</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | One frame / previous or next cut |
| <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Shift</kbd>+<kbd>Z</kbd> | Zoom in / out / fit |
| <kbd>Alt</kbd>+drag a clip / <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+drag | Slip what it shows / slide it between its neighbours |
| <kbd>Alt</kbd>+drag a cut | Roll the cut |
| <kbd>Shift</kbd>+<kbd>F</kbd> | Freeze the frame at the playhead |
| <kbd>Ctrl</kbd>+<kbd>C</kbd>, then <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd> | Paste only a clip's settings |
| <kbd>Ctrl</kbd>+<kbd>L</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Link / unlink clips |
| <kbd>A</kbd> / <kbd>Shift</kbd>+<kbd>A</kbd> | Select everything after the playhead / on this track |
| <kbd>Alt</kbd>+<kbd>←</kbd> <kbd>→</kbd> | Move clips by one frame (with <kbd>Shift</kbd>: ten) |
| <kbd>M</kbd> / <kbd>N</kbd> / <kbd>P</kbd> | Marker / snapping / ripple editing |
| <kbd>F</kbd> / <kbd>Shift</kbd>+<kbd>S</kbd> | Full-screen preview / scopes |
| <kbd>Alt</kbd>+<kbd>S</kbd> / <kbd>Alt</kbd>+<kbd>A</kbd> | Edit by text / AI agent |
| <kbd>Alt</kbd>+<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Edit, Colour, Audio workspace |
| <kbd>Ctrl</kbd>+<kbd>I</kbd> / <kbd>Ctrl</kbd>+<kbd>E</kbd> / <kbd>Ctrl</kbd>+<kbd>S</kbd> | Import / export / save |

All of them can be changed (<kbd>Ctrl</kbd>+<kbd>/</kbd>). On a Mac, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>.

## What it doesn't do yet

- **No HDR export.** HDR footage from a phone or camera imports and is converted to normal (SDR) colours; the engine works in 8 bits.
- No roto brush for painting a cut-out by hand, no particle system, no node compositing.
- Mask settings can't have keyframes; a mask can follow what was tracked.
- The vertical copy finds the subject by movement, detail and skin colour. It isn't a face detector, so look the result over.
- No 3D models: 3D layers are flat pictures in space.
- Tracking follows a point or area, not a camera's path through a scene.
- Long stacks of heavy effects at 4K are slow.

Bug reports and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Under the hood

- Editor UI: Next.js (static export) with React, inside an Electron shell (`shell/`) that also hosts the agent bridge.
- Timeline engine and compositor: [OpenCut classic](https://github.com/opencut-app/opencut-classic) (MIT) with its prebuilt WebAssembly compositor.
- Effects: GLSL shaders run by a WebGL2 pass (`apps/web/src/services/renderer/fx`), shared by preview and export.
- Video decoding and encoding: WebCodecs through [mediabunny](https://mediabunny.dev).
- No telemetry. It only goes online when you ask for something that lives there: Google Fonts when you use a web font (many titles, templates and caption styles do), Wikimedia Commons, NASA or Openverse when you search for stock, and Hugging Face to download the speech or cut-out model the first time you use it.

Docs: [effects](docs/effects.md) · [agent tools](docs/agent-tools.md) · [how effects render](docs/effects-renderer.md) · [keyframes](docs/keyframes.md).

## Build it yourself

You need a current [Node.js](https://nodejs.org) (developed on 24) and [Bun](https://bun.sh) 1.3.12 or newer.

```powershell
git clone <this repository>
cd <folder>
bun install
npm --prefix shell ci
node shell/scripts/build.mjs --public --installer     # the app, an installer and a zip, in dist/
```

The build makes the app for the system it runs on. `.github/workflows/release.yml` builds Windows and Mac downloads when a version tag is pushed.

## Develop and test

```powershell
cd apps/web; bunx tsc --noEmit            # type-check
bun test                                  # unit tests, about a minute
cd ../../shell
node test/shader-lab.mjs                  # compiles and measures every effect shader in seconds
node test/e2e.mjs                         # end to end in the real app (needs ffmpeg on PATH)
node test/e2e-fx.mjs                      # transitions and every effect
node test/e2e-grade.mjs                   # curves, LUTs, scopes, keyframes
node test/e2e-keys.mjs                    # shortcuts and mouse editing
node test/e2e-filmstrip.mjs               # thumbnails, skimming, clicking
node test/e2e-studio.mjs                  # titles, motion, sound and scenes through the agent tools
node test/e2e-packs.mjs                   # packs from other tools
node test/e2e-motion.mjs                  # speed ramps, reverse, slow motion
node test/e2e-pro.mjs                     # tracking, stabilising, 3D, formulas, nested timelines, multicam
node test/e2e-cutout.mjs                  # cut-outs and light copies, with a tiny stand-in model
node test/e2e-library.mjs                 # voice recording, stock media, templates (with a stand-in microphone and library)
node test/e2e-editing.mjs                 # trims, freeze, links, locks, versions
node test/e2e-range.mjs                   # in and out, source viewer, GIF and sound exports
node test/e2e-speech.mjs                  # edit by text, read aloud
node test/e2e-assistant.mjs               # the chat with an agent
node test/e2e-compositing.mjs             # mattes, parenting, motion blur, masks
node test/e2e-color.mjs                   # auto colour, matching, the vertical copy
node test/lab/compositing-lab.mjs         # mask, matte and motion blur shaders against known answers
node test/picture-lab.mjs                 # slow motion, stabilising, 3D and cut-outs against known answers
node test/e2e-interchange.mjs             # timelines from and for other editors
node test/e2e-audio.mjs                   # mixer, audio effects, clean-up
node test/perf.mjs                        # frame times while zooming, scrolling and playing
```

`e2e-audio` needs the app started from a build made with `AS_TIMELINE_TEST=1`. The UI tests open the app off-screen. `node test/shader-lab.mjs --docs` rewrites `docs/effects.md`; `--sheet <photo>` renders every effect onto a picture so you can look at it.

## Licence and credits

MIT, see [LICENSE](LICENSE). This project is a derivative of OpenCut (MIT, © OpenCut); that notice must stay. Third-party components and their licences are listed in [NOTICE.md](NOTICE.md).

CapCut, Premiere Pro and After Effects are trademarks of their owners. This project is not affiliated with or endorsed by them; the names appear only to say what kind of tool this is.
