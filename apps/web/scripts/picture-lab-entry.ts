// What shell/test/picture-lab.mjs needs from the app, for a bare window.
import { drawCut } from "../src/services/renderer/picture/cut";
import { GlKit } from "../src/services/renderer/picture/gl-kit";
import { drawInBetween } from "../src/services/renderer/picture/in-between";
import { drawSteady } from "../src/services/renderer/picture/steady";
import { SpaceStage } from "../src/services/renderer/space/space-stage";
import * as space from "../src/space/camera";

Object.assign(globalThis, { pictureLab: { GlKit, drawCut, drawInBetween, drawSteady, SpaceStage, space } });
