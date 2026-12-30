# One Simulation for Unreal Engine (Win64, beta)

Projection-mapping previs inside the Unreal Editor. Bring your own venue model, hang real projectors, feed them live video over NDI®, and check image size, shadows, scrims and illuminance before you get into the theater.

NDI® is a registered trademark of Vizrt NDI AB. See [ndi.video](https://ndi.video).

Korean guide: [README.ko.md](README.ko.md)

---

## Contents

1. [Features](#features)
2. [Requirements](#requirements)
3. [Installation](#installation)
4. [Quick start](#quick-start)
5. [The One Simulation window](#the-one-simulation-window)
6. [Projectors](#projectors)
7. [Video input (NDI)](#video-input-ndi)
8. [Screens and scrims](#screens-and-scrims)
9. [Measuring lux](#measuring-lux)
10. [Importing venues](#importing-venues)
11. [Performance](#performance)
12. [How the light is made](#how-the-light-is-made)
13. [Accuracy and known limitations](#accuracy-and-known-limitations)
14. [Troubleshooting](#troubleshooting)
15. [Third-party notices](#third-party-notices)
16. [Building from source](#building-from-source)

---

## Features

- **61 real projector models, 442 lenses.** Epson, Panasonic, Sony, Barco, Sharp/NEC, Christie, Optoma and Digital Projection. Throw ratio, lens shift range, resolution, brightness, body size and lens position come from the manufacturers' spec sheets and drawings.
- **Exact optics.** Zoom (throw ratio) and vertical / horizontal lens shift are simulated as an off-axis frustum. Each lens has its own shift limits. Ceiling mounting inverts the projector.
- **Realistic brightness.** Output in lumens is turned into candela, so the illuminance on the surface matches `lumens / image area`. Zoom position, picture mode and light-source hours reduce the output the way they do in a real projector.
- **Live video.** Each projector can show its own NDI source, a test pattern or any texture. A projector can show a cropped region of the source, so one wide output can be split across several projectors (edge-blend layouts).
- **Shadows.** Actors and set pieces cast real shadows from each projector.
- **Screens and scrims.** White screen, black screen, white cloth, white scrim, black scrim and holo gauze. On a scrim, the image lands on the cloth, and part of the light passes through to the stage behind it.
- **Lux measurement.** Min / average / max lux and uniformity over an image, and a color lux map across all images.
- **Bodies that look the part.** Each projector body uses the model's real size, brand color and lens position. Ceiling mounts add a bracket and a pipe.
- **One dockable window.** Everything is done in one panel that works like the One Simulation web app. You don't need the Details panel.
- **Example venue.** A fictional 16 × 14 m black box, so you can try everything without your own model.
- **Korean and English UI.** The window follows the editor language.

## Requirements

| | |
|---|---|
| OS | Windows 10/11, 64-bit |
| Engine | Unreal Engine 5.7, 5.8 or 5.9 |
| GPU | DirectX 12 GPU with Shader Model 6. Tested on an RTX 5080. Slower GPUs have not been tested yet. |
| NDI | The free **NDI Tools** or **NDI Runtime** from [ndi.video/tools](https://ndi.video/tools/). Required only for NDI video. |

The plugin does **not** ship NDI binaries. It loads the NDI runtime that is installed on the PC.

## Installation

1. Close the Unreal Editor.
2. Copy the `OneSimulation` folder for your engine version into your project's `Plugins` folder, for example `MyProject/Plugins/OneSimulation`. Create the `Plugins` folder if it doesn't exist.
3. Open the project. If the editor asks to rebuild modules, answer **Yes** (C++ projects only).
4. Check **Edit → Plugins → One Simulation** is enabled.
5. To receive video, install **NDI Tools** from [ndi.video/tools](https://ndi.video/tools/) and restart the editor.

## Quick start

1. Open **Tools → One Simulation Window** (or use the toolbar button).
2. If you don't have a venue yet, choose **Tools → Load Example Black Box**.
3. Move the viewport camera to where the projector hangs and look at the screen. Press **+ Projector**. The projector appears at the camera, aimed where you are looking.
4. Choose **Brand → Model → Lens**. Drag **Throw ratio** and **Shift V / H** until the orange frustum lines frame your surface.
5. Under **Input**, pick an NDI source, or leave **Test pattern** to check alignment.
6. Press **Fit exposure**. This sets a fixed exposure so the projected white shows as white, not blown out.
7. Press **Measure lux** to see how bright the image is.

Readouts (distance, image size, lux) need meshes with collision, because they are found with line traces.

## The One Simulation window

The window is dockable. It edits the projector selected in the list at the top. Every change can be undone with **Ctrl+Z**.

| Section | What it does |
|---|---|
| Projector list | **+ Projector**, **Duplicate**, **Delete**, and an on / off switch for each projector. |
| Brand / Model / Lens | Picks the projector and lens from the catalog. **Manual** lets you enter a frustum yourself. |
| Zoom & shift | **Throw ratio** (limited to the lens's range), **Shift V / H** in % of image height / width (limited to the lens's range). A warning appears when V and H shift together exceed the combined limit. **Ceiling mount (inverted)**. |
| Light output | **Output (%)**, **Picture mode** (Brightest / Standard / Color accurate), **Light hours**, **Edge brightness**. |
| Input | **Source**: Test pattern, an NDI source, or a texture set in the Details panel. **Region**: whole image, a split (e.g. part 2 of 3 from the left), or a custom X · Y · W · H crop. |
| Position & aim | X · Y · Z in meters, Pan · Tilt · Roll in degrees. |
| Display | **Frustum lines**, **Body**, body **Color**, **Shadows**, **Color, 3 lights** or **Mono, 1 light**. |
| Readouts | Distance to the surface, image size W × H on the surface, lux at the image center. |
| Exposure | **Fit exposure** sets a manual exposure that matches the projected brightness. |
| Screens & scrims | Material type, **+ Screen**, **Apply to selected meshes**. |
| Lux | **Measure lux**, **Lux map (all)**, **Clear map**. |

## Projectors

**Catalog.** The list is in `Resources/Projectors.json`. Throw ratio, shift range, native resolution and rated lumens come from manufacturer spec sheets. Always check the latest datasheet before an installation.

**Lens position.** The light leaves from the lens, not the body center. For 60 of the 61 models, the lens position was read from the manufacturer's dimension drawing, so off-center lenses (for example Barco UDX, Barco UDM, Digital Projection Titan, Sony PHZ61) look correct. Christie Griffyn 4K35-RGB has no public drawing, so its lens is drawn at the center.

**Ceiling mount.** Turning on **Ceiling mount (inverted)** flips the image and the body, the way a projector hung upside down behaves. Vertical shift flips direction too.

**Brightness model.**

- *Output (%)*: dimming or a lower power mode.
- *Picture mode*: Brightest (rated lumens), Standard (85 %), Color accurate (70 %).
- *Zoom*: many lenses lose light toward the tele end. The loss follows the lens data.
- *Light hours*: laser / lamp ageing.
- *Edge brightness*: brightness at the image corners compared with the center. Total light is kept the same, so the average stays correct.

## Video input (NDI)

- The source list shows the NDI sources on the network. It refreshes when you open it.
- Projectors showing the same source share one receiver and one texture, so ten projectors on one source cost about the same as one.
- Video is received as UYVY and converted on the GPU.
- Measured on an RTX 5080 (UE 5.7 to 5.9): first frame in under 0.6 s, switching source takes about 0.1 s, and when a sender restarts the projector reconnects within about 2 s.
- **Use wired LAN** for shows. Wi-Fi works but drops frames more easily.
- Splitting one wide output: give each projector the same source and set **Region** to *Split across N, part k*, or enter a custom crop.

## Screens and scrims

| Type | Default pass-through |
|---|---|
| White screen | 0 % (opaque) |
| Black screen | 0 % |
| White cloth | 12 % |
| White scrim | 50 % |
| Black scrim | 60 % |
| Holo gauze | 85 % |

**+ Screen** adds a 5 m flat screen in front of the view. **Apply to selected meshes** puts the material on your own meshes. Edit `Color`, `Pass` and `Roughness` in the material instances under `Content/OneSimulation/Materials/Screens`.

Scrims are a fine 8 × 8 dot pattern: `1 − Pass` of the surface blocks light, in the camera and in the shadow maps. Measured pass-through is within about 3 percentage points of the setting. Up close you can see the dots, and shadows through a scrim can shimmer slightly.

## Measuring lux

- **Measure lux** casts a grid of rays across the selected projector's image. It reports min / average / max lux and uniformity (min / average). The value sums **every projector that is on** and assumes a full-white image.
- **Lux map (all)** paints colored points on every image, from blue (low) to red (high), on one shared scale. **Clear map** removes them.
- The lux shown at the image center in the readouts is for the selected projector alone.

The average matches `lumens / image area` within 0.1 %. Real-world readings also depend on screen gain, lens condition and calibration, which the plugin cannot know. Use **Calibration** in the Details panel to match a meter reading.

## Importing venues

**Your own model.** Import FBX, glTF, Datasmith or anything Unreal supports, as usual. Meshes need collision for readouts and lux.

**SketchUp models.** Models with many large textures may show blurry textures. Run `r.TextureStreaming 0` in the console if that happens.

**One Simulation web app files (optional).** **Tools → Import One Simulation File...** reads a `.glb` exported from the web app, including the venue, projectors and lights. Assets go to `Content/OneSimulation/<project>`.

- Importing the same file again into the **same level** asks whether to replace what you imported before. **Yes** overwrites those assets in place, so nothing piles up.
- If another level already uses assets with that project name, you are asked whether to overwrite them (this changes that level too), make a new set (`<project>_2`, `_3`, …), or cancel.

## Performance

Measured on an RTX 5080, 1920 × 1080 viewport, UE 5.9, 4 NDI sources:

| Scene | Average fps | 1 % low fps |
|---|---|---|
| 24 projectors, no scrim | 80 | 71 |
| 8 projectors + a scrim filling the view | — | 77 |
| 18 projectors + a scrim filling the view | smooth | — |
| 20–24 projectors + a scrim filling the view | stutters | 18 (at 24) |

Tips:

- **Turn off editor autosave** during playback (*Editor Preferences → Loading & Saving → Auto Save*). An autosave caused a 0.2 s freeze in testing.
- **Mono, 1 light** is three times cheaper. Use it for brightness checks only, because the image is greyscale.
- Turn off **Shadows** on projectors that don't need them.
- With many projectors and scrims, Virtual Shadow Maps may warn that the page pool is full. Raising `r.Shadow.Virtual.MaxPhysicalPages` helps. `r.Shadow.Virtual.SMRT.RayCountLocal 0` fixes the scrim slowdown at 20+ projectors, but it changes shadows for the whole project, so the plugin doesn't set it.

## How the light is made

- A projector is three spot lights (red, green and blue) with a light function. The light function maps each lit point to image coordinates and samples the video there. The spot lights are point sources, so shadows are sharp, like a real lens.
- **Mono** mode uses one light. It is three times cheaper but greyscale.
- Projectors are ordinary Unreal lights. Lumen, reflections and post-processing work as usual.

## Accuracy and known limitations

What has been checked:

- Image size and lens shift match the spec-sheet geometry within 0.1 %.
- Brightness matches the One Simulation web app formula in 1206 of 1208 lens cases. The other two are models with digital zoom.
- On a white screen the measured luminance is within 2 % of theory.

Known limitations:

- **Win64 only.**
- **Not checked against a real theater** with a light meter yet.
- **Not tested on slower GPUs** than an RTX 5080.
- Rear-projection screens are not modeled. Holo gauze has no angle-dependent gain.
- Lumen global illumination may bounce projector light as white (not verified).
- Lens position: for some models the catalog body height includes the feet, so the lens may sit a few millimeters to 2 cm off. Christie Griffyn's lens is drawn at the center.
- Combined V + H shift uses an elliptical approximation of the limit and only warns, because manufacturers publish the limit as a chart, not a formula.

## Troubleshooting

| Problem | Try this |
|---|---|
| The NDI list is empty | Install NDI Tools, restart the editor. Check that the sender and the PC are on the same network and that the firewall allows NDI. |
| Round white light instead of video | The projector material failed to compile. Check the Output Log for `OneSim` errors, then reopen the level. |
| Image is blown out | Press **Fit exposure**. |
| Readouts show "—" | The center ray hit nothing. Add collision to the meshes. |
| Stutter with many scrims | See [Performance](#performance). |
| Blurry textures on a SketchUp model | `r.TextureStreaming 0` |

## Third-party notices

- **NDI®** is a registered trademark of Vizrt NDI AB. This plugin uses the NDI runtime installed by the user from [ndi.video](https://ndi.video). Get NDI Tools at [ndi.video/tools](https://ndi.video/tools/).
- Projector names and brands are trademarks of their owners. Projector data comes from public manufacturer spec sheets and drawings. The plugin is not affiliated with or endorsed by any manufacturer.

## Building from source

Requires Visual Studio 2022 17.14+ with *Game development with C++* and *Desktop development with C++*, the Windows SDK 10.0.22621+, and the .NET Framework 4.8 SDK.

Run `unreal\build-plugin.bat`. It uses `C:\Program Files\Epic Games\UE_5.9` unless `UE_ROOT` is set. The output goes to `unreal\Build\OneSimulation`.

The projector catalog is generated from the web app with `node scripts/make-unreal-catalog.mjs`. Run it again after changing `src/data/projectors.js`.
