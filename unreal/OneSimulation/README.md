# One Simulation for Unreal Engine (Win64, beta)

Projection-mapping previs inside the Unreal Editor.

- **Real projectors.** Pick from 52 projector models and 373 lenses (Epson, Panasonic, Sony, Barco, Sharp/NEC, Optoma, Digital Projection). Throw ratio, lens shift range, resolution and brightness come from the manufacturers' spec sheets. Zoom, picture mode and light-source hours lower the output the way they do in a real projector.
- **Project onto anything.** Each projector lights the meshes in your level with an NDI feed, a texture or a test pattern. Lens shift (off-axis projection) is exact. Actors and set pieces cast real shadows.
- **Screens and scrims.** White and black screens, white cloth, white and black scrims, and holo gauze. The image lands on the scrim, and part of the light passes through to the stage behind it.
- **One window.** *Tools → One Simulation Window* (or the toolbar button) opens a dockable panel. Use it to add, duplicate and delete projectors, choose model and lens, and set zoom, shift, brightness, input, position and aim. It also shows distance, image size and lux at the image center, and sets the exposure.
- **Example venue.** *Tools → Load Example Black Box* imports a fictional 16 × 14 m black box with a back wall, a cube and two projectors, so you can try everything without your own model.
- **Lux measurement.** *Measure lux* casts rays across the selected image and reports min / average / max lux and uniformity, summing every projector that is on (full-white image). *Lux map (all)* paints colored points on every image (blue low → red high, one shared scale). Meshes need collision.
- **Optional web app import.** Plans made in the One Simulation web app (venue, projectors, lights) can be imported from a `.glb` (*Tools → Import One Simulation File...*).

The editor UI follows the editor language: Korean when the editor is set to Korean, English otherwise.

## Requirements

- Windows 64-bit, Unreal Engine 5.7, 5.8 or 5.9.
- To receive NDI video: the free **NDI Runtime** or **NDI Tools** from [ndi.video](https://ndi.video/tools/). The plugin loads the NDI runtime that is installed on the PC. It does not ship any NDI binaries.
- Building from source: Visual Studio 2022 17.14+ with *Game development with C++* and *Desktop development with C++*, plus the Windows SDK 10.0.22621+ and the .NET Framework 4.8 SDK.

## Quick start

1. Enable the plugin (*Edit → Plugins → One Simulation*) and restart the editor.
2. Open *Tools → One Simulation Window*.
3. Move the viewport camera to where the projector hangs, look at the screen, and press **+ Projector**. The projector appears there, aimed where you are looking.
4. Choose **Brand → Model → Lens**. Then drag **Throw ratio** (zoom) and **Shift V / H** until the orange frustum lines frame your surface.
5. Under **Input**, pick an NDI source. The list shows the sources currently on the network. Leave it on *Test pattern* to check alignment.
6. Press **Fit exposure**. This sets a manual exposure, so the projected white shows as white instead of being blown out.
7. For a scrim: choose a type under **Screens & scrims**. Then press **+ Screen**, or select your own mesh and press **Apply to selected meshes**.

Readouts need surfaces with collision, because the image center is found with a line trace.

## How the light is made

- A projector is three spot lights (red, green, blue) with a light function. The light function maps every lit point to the projector's image coordinates and samples the video there. Mono mode uses one light. It is 3× cheaper, but the image is greyscale, so use it for brightness checks only.
- Intensity in candela is computed from the actual lumens, so center illuminance matches `lumens / image area`. Edge falloff is adjustable.
- NDI is received as UYVY and converted on the GPU. Projectors that show the same source share one receiver and one texture.
- Scrims are masked materials with a fine 4×4 dot pattern. They block `1 − Pass` of the pixels, in the camera and in the shadow maps, so roughly `Pass` of the light reaches the stage behind them. Up close you can see the dots. Shadows through a scrim can shimmer. Edit `Color`, `Pass` and `Roughness` in `Content/OneSimulation/Materials/Screens`.

## Known limitations

- Win64 only.
- Rear projection screens are not modeled. Holo gauze uses the same dot model and has no angle-dependent gain.
- Lumen global illumination may bounce projector light as white (not verified).
- Re-importing a web app file keeps the old mesh assets. Delete them in `Content/OneSimulation/<project>` if you don't need them.

## Third-party software

NDI® is a registered trademark of Vizrt NDI AB. NDI is used by loading the NDI runtime that the user installs from [ndi.video](https://ndi.video). Projector data comes from public manufacturer spec sheets; verify against the latest datasheet before installation.

## Building

Run `unreal\build-plugin.bat`. It uses `C:\Program Files\Epic Games\UE_5.9` unless `UE_ROOT` is set. The output goes to `unreal\Build\OneSimulation`. Copy that folder into your project's `Plugins` folder.

The projector list is generated from the web app with `node scripts/make-unreal-catalog.mjs`. Run it again after changing `src/data/projectors.js`.

Korean guide: [README.ko.md](README.ko.md)
