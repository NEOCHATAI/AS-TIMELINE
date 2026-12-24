# Third-party notices

AS: TIMELINE is released under the MIT licence (see `LICENSE`). It includes or depends on the following. Each keeps its own licence; the full texts ship inside the packages.

| Component | Licence | Used for |
| --- | --- | --- |
| [OpenCut classic](https://github.com/opencut-app/opencut-classic) | MIT, © OpenCut | The editor this project is built on: timeline, project model, UI foundations |
| opencut-wasm | MIT | Prebuilt compositor (WebAssembly) |
| [mediabunny](https://mediabunny.dev) | MPL-2.0 | Reading and writing video files (unmodified; source at the link) |
| [dotLottie Web](https://github.com/LottieFiles/dotlottie-web) with [ThorVG](https://www.thorvg.org) | MIT | Playing Lottie animations |
| [Electron](https://www.electronjs.org) | MIT | Desktop shell |
| [Next.js](https://nextjs.org), [React](https://react.dev), [Zustand](https://github.com/pmndrs/zustand), [culori](https://culorijs.org) | MIT | Interface |
| [Inter](https://rsms.me/inter/) | SIL Open Font License 1.1 | The interface's typeface |
| [Hugeicons (free set)](https://hugeicons.com) | MIT | Icons |
| [Hugging Face Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 | Running the speech model for captions and the cut-out models |
| [Model Context Protocol SDK](https://github.com/modelcontextprotocol) | Apache-2.0 | Agent (MCP) server |
| [@electron/packager](https://github.com/electron/packager), [electron-builder](https://www.electron.build) | BSD-2-Clause, MIT | Building the apps and installers |
| [Playwright (core)](https://playwright.dev) | Apache-2.0 | Development only: end-to-end tests |

## The effect and transition library

`apps/web/public/library/` holds shaders by other people, converted so the app can show and render them. Every entry keeps its author and licence, and the app shows both when you right-click it.

- **[GL Transitions](https://github.com/gl-transitions/gl-transitions)**: MIT, except one entry under the BSD 3-Clause licence. By 25 authors, named in each entry.
  The BSD entry is Page Curl, adapted by Sergey Kosarevsky from WebVfx:

  > Copyright (c) 2010 Hewlett-Packard Development Company, L.P. All rights reserved.
  >
  > Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
  >
  > - Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
  > - Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
  > - Neither the name of Hewlett-Packard nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
  >
  > THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

- **[ISF Files](https://github.com/Vidvox/ISF-Files)** by VIDVOX and others: MIT.

Test files in `apps/web/src/interchange/__tests__` include samples from [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO) (Apache-2.0).

## Things downloaded at run time

- **Speech model for captions** (Whisper-family, from Hugging Face): downloaded the first time you generate captions, only when you do. Its own licence applies. Your audio is not uploaded.
- **Cut-out models** (from Hugging Face), downloaded the first time you cut something out. Your footage is not uploaded.
  - People: [MODNet](https://github.com/ZHKKKe/MODNet), Apache-2.0, as converted in `Xenova/modnet`.
  - Anything: [BiRefNet lite](https://github.com/ZhengPeng7/BiRefNet), MIT, as converted in `onnx-community/BiRefNet_lite-ONNX`.
- **Stock files**: found through Wikimedia Commons, NASA and Openverse when you search. Each belongs to its author; the app shows its licence and keeps the credit.
- **Web fonts**: fetched from Google Fonts when a text, title, template or caption style uses one.

## Bundled files

- `apps/web/public/fonts/`: the font atlas used by the title editor, from OpenCut; the fonts in it are open-licensed (see Google Fonts for each family).
- `apps/web/public/flags/`: country flags from OpenCut.
- `apps/web/public/effects/preview.jpg`: the sample picture used for effect thumbnails, from OpenCut.

## Not included

AS: TIMELINE contains no code from Adobe, ByteDance (CapCut) or any other commercial editor. The app's own effects are original shaders written for this project from public descriptions of the techniques (bilateral filtering, median networks, monotone cubic curves, ACES-style tone mapping, Rec. 709 chroma and so on).
