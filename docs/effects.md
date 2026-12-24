# Effects

59 effects. This page is generated from the code (`node test/shader-lab.mjs --docs` in `shell`), so it always matches the app.

Every effect can sit on a clip or on an **effect layer** (it then affects everything underneath for as long as you make it), stacks with others in any order, and works the same in the preview and in exports. In both places every number, switch, choice and colour can be **keyframed** with the diamond next to it, and an agent can do the same with `animate_effect`. Effects marked *neutral* do nothing until you move them, like the correction tools in most editors.

## Color grading

### Color adjust *(neutral until adjusted)*

Type id: `color-adjust`. Also found by searching: brightness, contrast, saturation, temperature, grade.

| Setting | Range | Default |
| --- | --- | --- |
| Brightness (`brightness`) | -100 to 100 | 0 |
| Contrast (`contrast`) | -100 to 100 | 0 |
| Saturation (`saturation`) | -100 to 100 | 0 |
| Temperature (`temperature`) | -100 to 100 | 0 |

### Basic correction *(neutral until adjusted)*

Type id: `grade-basic`. Also found by searching: exposure, contrast, white balance, temperature, tint, highlights, shadows, whites, blacks, saturation, vibrance.

| Setting | Range | Default |
| --- | --- | --- |
| Temperature (`temperature`) | -100 to 100 | 0 |
| Tint (`tint`) | -100 to 100 | 0 |
| Exposure (stops) (`exposure`) | -5 to 5 | 0 |
| Contrast (`contrast`) | -100 to 100 | 0 |
| Highlights (`highlights`) | -100 to 100 | 0 |
| Shadows (`shadows`) | -100 to 100 | 0 |
| Whites (`whites`) | -100 to 100 | 0 |
| Blacks (`blacks`) | -100 to 100 | 0 |
| Saturation (`saturation`) | 0 to 200 | 100 |
| Vibrance (`vibrance`) | -100 to 100 | 0 |

### Color wheels *(neutral until adjusted)*

Type id: `color-wheels`. Also found by searching: lift, gamma, gain, shadows, midtones, highlights, split tone, grade, wheels.

| Setting | Range | Default |
| --- | --- | --- |
| Shadows hue (`shHue`) | 0 to 360 | 0 |
| Shadows colour (`shAmt`) | 0 to 100 | 0 |
| Shadows level (`shLvl`) | -100 to 100 | 0 |
| Midtones hue (`mdHue`) | 0 to 360 | 0 |
| Midtones colour (`mdAmt`) | 0 to 100 | 0 |
| Midtones level (`mdLvl`) | -100 to 100 | 0 |
| Highlights hue (`hiHue`) | 0 to 360 | 0 |
| Highlights colour (`hiAmt`) | 0 to 100 | 0 |
| Highlights level (`hiLvl`) | -100 to 100 | 0 |
| Mix (`mix`) | 0 to 100 | 100 |

### Curves *(neutral until adjusted)*

Type id: `curves`. Also found by searching: rgb curves, tone curve, contrast, s-curve, levels, per channel.

| Setting | Range | Default |
| --- | --- | --- |
| Curves (`curves`) | curve editor | (set in the panel) |
| Mix (`mix`) | 0 to 100 | 100 |

### Levels *(neutral until adjusted)*

Type id: `levels`. Also found by searching: black point, white point, gamma, input, output, histogram.

| Setting | Range | Default |
| --- | --- | --- |
| Input black (`inBlack`) | 0 to 100 | 0 |
| Input white (`inWhite`) | 0 to 100 | 100 |
| Gamma (`gamma`) | 10 to 300 | 100 |
| Output black (`outBlack`) | 0 to 100 | 0 |
| Output white (`outWhite`) | 0 to 100 | 100 |

### Color range (HSL) *(neutral until adjusted)*

Type id: `hsl-secondary`. Also found by searching: secondary, isolate, skin, sky, selective color, hue, qualifier, replace color.

| Setting | Range | Default |
| --- | --- | --- |
| Pick hue (`hue`) | 0 to 360 | 120 |
| Range (`range`) | 1 to 180 | 30 |
| Softness (`softness`) | 0 to 100 | 50 |
| Ignore dull colours (`satMin`) | 0 to 100 | 15 |
| Shift hue (`hueShift`) | -180 to 180 | 0 |
| Saturation (`saturation`) | -100 to 100 | 0 |
| Lightness (`lightness`) | -100 to 100 | 0 |
| Show selection (`showMask`) | on / off | off |

### Look (LUT)

Type id: `look`. Also found by searching: lut, cube, film, preset, cinematic, teal orange, noir, bleach bypass, creative.

| Setting | Range | Default |
| --- | --- | --- |
| Built-in look (`look`) | None / Teal & orange / Bleach bypass / Warm film / Cool film / Cross process / Noir / Day for night / Golden hour / Cold steel / Green terminal / Faded matte / Vivid pop | teal-orange |
| Your LUT (.cube) (`lut`) | import a .cube file | none |
| Intensity (`intensity`) | 0 to 100 | 100 |

### Filmic tone map

Type id: `filmic`. Also found by searching: aces, hdr, highlights, roll-off, cinema, tonemap, exposure.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 100 |
| Exposure (stops) (`exposure`) | -3 to 3 | 0 |

### Channel mixer *(neutral until adjusted)*

Type id: `channel-mixer`. Also found by searching: rgb, black and white mix, monochrome, swap channels, cross.

| Setting | Range | Default |
| --- | --- | --- |
| Red from red (`rr`) | -200 to 200 | 100 |
| Red from green (`rg`) | -200 to 200 | 0 |
| Red from blue (`rb`) | -200 to 200 | 0 |
| Green from red (`gr`) | -200 to 200 | 0 |
| Green from green (`gg`) | -200 to 200 | 100 |
| Green from blue (`gb`) | -200 to 200 | 0 |
| Blue from red (`br`) | -200 to 200 | 0 |
| Blue from green (`bg`) | -200 to 200 | 0 |
| Blue from blue (`bb`) | -200 to 200 | 100 |
| Black & white (use the red row) (`mono`) | on / off | off |

### Tint (map black & white)

Type id: `tint-map`. Also found by searching: duotone, gradient map, colorize, monochrome, sepia, two colour.

| Setting | Range | Default |
| --- | --- | --- |
| Map black to (`shadows`) | colour | #000000 |
| Map white to (`highlights`) | colour | #ffffff |
| Amount (`amount`) | 0 to 100 | 100 |

### Vignette (pro) *(neutral until adjusted)*

Type id: `vignette-pro`. Also found by searching: darken edges, spotlight, focus, feather, roundness.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | -100 to 100 | 0 |
| Midpoint (`midpoint`) | 0 to 100 | 50 |
| Roundness (`roundness`) | 0 to 100 | 0 |
| Feather (`feather`) | 1 to 100 | 50 |

## Looks & styles

### Black & white

Type id: `black-white`. Also found by searching: mono, grayscale, noir.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 100 |

### Sepia

Type id: `sepia`. Also found by searching: brown, retro, old.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 80 |

### Vintage film

Type id: `vintage`. Also found by searching: retro, film, faded.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 70 |

### Cinematic

Type id: `cinematic`. Also found by searching: teal, orange, movie, grade.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 70 |

### Vivid

Type id: `vivid`. Also found by searching: pop, saturation, punchy.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 60 |

### Warm

Type id: `warm`. Also found by searching: golden, sunset, temperature.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 60 |

### Cool

Type id: `cool`. Also found by searching: blue, cold, temperature.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 60 |

### Duotone

Type id: `duotone`. Also found by searching: two, tone, aqua, poster.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 90 |

### Invert

Type id: `invert`. Also found by searching: negative.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 100 |

### Vignette

Type id: `vignette`. Also found by searching: dark, edges, focus.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 65 |

## Noise & grain

### Film grain

Type id: `film-grain`. Also found by searching: noise, analog, texture.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 45 |

### VHS

Type id: `vhs`. Also found by searching: tape, retro, camcorder, 90s.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 65 |

### Noise

Type id: `noise`. Also found by searching: grain, static, dirty, texture, random.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 25 |
| Size (`size`) | 0 to 100 | 20 |
| Colour noise (`chroma`) | 0 to 100 | 0 |
| Animate (`animate`) | on / off | on |

### Film grain (pro)

Type id: `film-grain-pro`. Also found by searching: grain, 35mm, 16mm, analog, emulsion, cinema.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 35 |
| Grain size (`size`) | 0 to 100 | 30 |
| Roughness (`rough`) | 0 to 100 | 50 |
| Shadows (`shadows`) | 0 to 100 | 70 |
| Highlights (`highlights`) | 0 to 100 | 40 |
| Colour (`chroma`) | 0 to 100 | 15 |

### Denoise

Type id: `denoise`. Also found by searching: clean, smooth, noise reduction, bilateral, grain.

| Setting | Range | Default |
| --- | --- | --- |
| Strength (`strength`) | 0 to 100 | 50 |
| Radius (`radius`) | 1 to 10 | 3 |
| Keep detail (`detail`) | 0 to 100 | 50 |

### Despeckle

Type id: `despeckle`. Also found by searching: median, dust, dead pixels, salt, pepper, clean.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 100 |

### Fractal noise

Type id: `clouds`. Also found by searching: clouds, smoke, fog, mist, texture, atmosphere, overlay.

| Setting | Range | Default |
| --- | --- | --- |
| Blend (`blend`) | Screen / Add / Overlay / Multiply / Soft light | screen |
| Amount (`amount`) | 0 to 100 | 50 |
| Scale (`scale`) | 1 to 100 | 40 |
| Detail (`detail`) | 1 to 8 | 5 |
| Drift speed (`speed`) | 0 to 100 | 20 |
| Contrast (`contrast`) | 0 to 100 | 40 |

## Blur & sharpen

### Blur

Type id: `blur`. Also found by searching: blur, soft, defocus.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 15 |

### Sharpen

Type id: `sharpen`. Also found by searching: crisp, detail, clarity.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 50 |

### Hide area

Type id: `hide-area`. Also found by searching: censor, face, number plate, mosaic, privacy, blur, pixelate.

| Setting | Range | Default |
| --- | --- | --- |
| Look (`look`) | Blur / Pixels / Black | blur |
| Shape (`shape`) | Oval / Box | oval |
| Across (`x`) | -50 to 150 | 50 |
| Down (`y`) | -50 to 150 | 50 |
| Width (`width`) | 0 to 200 | 25 |
| Height (`height`) | 0 to 200 | 35 |
| Turn (`turn`) | -3600 to 3600 | 0 |
| Amount (`amount`) | 0 to 100 | 50 |
| Soft edge (`soft`) | 0 to 100 | 15 |

### Smooth blur

Type id: `blur-smooth`. Also found by searching: gaussian, soft, defocus, hq, background.

| Setting | Range | Default |
| --- | --- | --- |
| Radius (`radius`) | 0 to 100 | 20 |

### Motion blur

Type id: `blur-motion`. Also found by searching: directional, streak, speed, whip, smear.

| Setting | Range | Default |
| --- | --- | --- |
| Angle (`angle`) | -180 to 180 | 0 |
| Length (`length`) | 0 to 200 | 30 |

### Radial blur

Type id: `blur-radial`. Also found by searching: zoom, spin, twist, speed, burst.

| Setting | Range | Default |
| --- | --- | --- |
| Type (`mode`) | Zoom / Spin | zoom |
| Amount (`amount`) | 0 to 100 | 35 |
| Centre X (`cx`) | 0 to 100 | 50 |
| Centre Y (`cy`) | 0 to 100 | 50 |

### Unsharp mask

Type id: `unsharp`. Also found by searching: sharpen, detail, clarity, crisp, texture.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 400 | 100 |
| Radius (`radius`) | 1 to 30 | 3 |
| Threshold (`threshold`) | 0 to 100 | 0 |

### Smooth skin

Type id: `smooth-skin`. Also found by searching: beauty, retouch, face, soften, complexion, blemish, pimple, makeup, portrait.

| Setting | Range | Default |
| --- | --- | --- |
| Strength (`strength`) | 0 to 100 | 50 |
| Texture (`texture`) | 0 to 100 | 75 |
| Size (`size`) | 0 to 100 | 40 |
| Skin range (`range`) | -100 to 100 | 0 |
| Skin tone (`tone`) | -100 to 100 | 0 |
| Show what is smoothed (`show`) | on / off | off |

## Distort

### Glitch

Type id: `glitch`. Also found by searching: digital, error, distort.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 55 |

### RGB split

Type id: `rgb-split`. Also found by searching: chromatic, aberration, 3d.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 40 |

### Pixelate

Type id: `pixelate`. Also found by searching: mosaic, censor, 8-bit.

| Setting | Range | Default |
| --- | --- | --- |
| Block size (`size`) | 0 to 100 | 30 |

### Mirror

Type id: `mirror`. Also found by searching: reflect, symmetry.

| Setting | Range | Default |
| --- | --- | --- |
| Axis (`position`) | 5 to 95 | 50 |

### Camera shake

Type id: `shake`. Also found by searching: handheld, impact, beat.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 40 |
| Speed (`speed`) | 0 to 100 | 50 |

### Zoom pulse

Type id: `zoom-pulse`. Also found by searching: beat, bounce, punch.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 40 |
| Speed (`speed`) | 0 to 100 | 40 |

### Lens distortion

Type id: `lens-distortion`. Also found by searching: barrel, pincushion, fisheye, wide angle, correct.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | -100 to 100 | 30 |
| Fill the frame (`fit`) | on / off | on |

### Chromatic aberration

Type id: `chromatic-aberration`. Also found by searching: lens, fringe, color split, prism, cheap lens.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 35 |
| Keep centre sharp (`centre`) | 0 to 100 | 70 |

### Wave warp

Type id: `wave-warp`. Also found by searching: ripple, water, heat, wobble, sine.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | 0 to 100 | 30 |
| Wave size (`size`) | 1 to 100 | 40 |
| Speed (`speed`) | 0 to 100 | 40 |
| Direction (`angle`) | 0 to 180 | 0 |

### Twirl

Type id: `twirl`. Also found by searching: swirl, spin, vortex, whirl.

| Setting | Range | Default |
| --- | --- | --- |
| Angle (`angle`) | -720 to 720 | 180 |
| Radius (`radius`) | 1 to 100 | 50 |
| Centre X (`cx`) | 0 to 100 | 50 |
| Centre Y (`cy`) | 0 to 100 | 50 |

### Bulge

Type id: `bulge`. Also found by searching: pinch, magnify, fisheye, squeeze, funny.

| Setting | Range | Default |
| --- | --- | --- |
| Amount (`amount`) | -100 to 100 | 50 |
| Radius (`radius`) | 1 to 100 | 50 |
| Centre X (`cx`) | 0 to 100 | 50 |
| Centre Y (`cy`) | 0 to 100 | 50 |

### Kaleidoscope

Type id: `kaleidoscope`. Also found by searching: mirror, symmetry, pattern, mandala, psychedelic.

| Setting | Range | Default |
| --- | --- | --- |
| Segments (`segments`) | 2 to 16 | 6 |
| Rotation (`angle`) | -180 to 180 | 0 |
| Zoom (`zoom`) | 20 to 300 | 100 |
| Spin speed (`spin`) | -100 to 100 | 0 |

## Stylize

### Dreamy glow

Type id: `glow`. Also found by searching: bloom, soft, aero, light.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 55 |

### Light leak

Type id: `light-leak`. Also found by searching: flare, warm, film, sun.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 60 |

### Old TV

Type id: `crt`. Also found by searching: scanlines, crt, monitor, retro.

| Setting | Range | Default |
| --- | --- | --- |
| Intensity (`intensity`) | 0 to 100 | 70 |

### Halftone

Type id: `halftone`. Also found by searching: dots, comic, print.

| Setting | Range | Default |
| --- | --- | --- |
| Dot size (`size`) | 0 to 100 | 35 |

### Bloom

Type id: `bloom`. Also found by searching: glow, highlights, dreamy, halation, light, soft.

| Setting | Range | Default |
| --- | --- | --- |
| Threshold (`threshold`) | 0 to 100 | 65 |
| Radius (`radius`) | 1 to 100 | 40 |
| Intensity (`intensity`) | 0 to 200 | 60 |
| Tint (`tint`) | colour | #ffffff |

### Find edges

Type id: `edges`. Also found by searching: outline, sketch, sobel, line art, cartoon.

| Setting | Range | Default |
| --- | --- | --- |
| Strength (`strength`) | 0 to 100 | 60 |
| Line width (`width`) | 1 to 6 | 1 |
| Keep picture (`keep`) | 0 to 100 | 0 |
| Dark lines on white (`invert`) | on / off | off |

### Emboss

Type id: `emboss`. Also found by searching: relief, bump, stone, 3d.

| Setting | Range | Default |
| --- | --- | --- |
| Light angle (`angle`) | 0 to 360 | 135 |
| Depth (`depth`) | 0 to 100 | 50 |
| Keep colour (`keep`) | 0 to 100 | 0 |

### Posterize

Type id: `posterize`. Also found by searching: levels, poster, flat, limited colours, pop art.

| Setting | Range | Default |
| --- | --- | --- |
| Levels (`levels`) | 2 to 32 | 5 |

### Threshold

Type id: `threshold`. Also found by searching: black and white, high contrast, stencil, silhouette, 1-bit.

| Setting | Range | Default |
| --- | --- | --- |
| Level (`level`) | 0 to 100 | 50 |
| Softness (`softness`) | 0 to 50 | 3 |

## Keying

### Chroma key

Type id: `chroma-key`. Also found by searching: green screen, blue screen, remove background, matte, greenscreen.

| Setting | Range | Default |
| --- | --- | --- |
| Key colour (`key`) | colour | #00b140 |
| Similarity (`similarity`) | 0 to 100 | 40 |
| Smoothness (`smoothness`) | 0 to 100 | 15 |
| Spill removal (`spill`) | 0 to 100 | 60 |
| Edge shrink (`choke`) | -5 to 5 | 0 |
| Show matte (`matte`) | on / off | off |

### Luma key

Type id: `luma-key`. Also found by searching: remove black, remove white, brightness key, matte, overlay.

| Setting | Range | Default |
| --- | --- | --- |
| Threshold (`threshold`) | 0 to 100 | 20 |
| Softness (`softness`) | 0 to 100 | 15 |
| Remove the bright parts (`invert`) | on / off | off |
