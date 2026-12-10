# Pocket 16-Bit: How an 8-Bit Sketch Became a 3D Sega Handheld in the Browser

It started with a quick spark of inspiration on `v0.app`: I saw a neat vertical 8-bit handheld concept and wanted to build a static web console like that for GitHub Pages, with zero backend. At first, the project was literally named **Pocket NES** - the repository is still called `pocket-nes`, and its early `metadata.json` and `jsnes` package are still sitting in the tree as reminders of that first draft. Pretty soon, though, I realized I did not want another two-minute 8-bit toy. I wanted a proper 16-bit **Sega Mega Drive / Genesis** with a 6-button layout, a tactile 3D shell, a real CRT shader, and smooth controls across keyboard, gamepads, and mobile touchscreens.

![Studio product render concept of the Pocket 16-Bit 6-button handheld console on a dark desk](assets/cover.jpg "Pocket 16-Bit shell concept with a 4:3 display, D-pad, and six face buttons")

The illustrations in this article are visual concepts generated with Image 3 Pro based on the console's actual design. You can spin the real 3D handheld and play right away in the [live Pocket 16-Bit demo](https://lotargo.github.io/pocket-nes/), or inspect the code and Blender source in the [GitHub repository](https://github.com/Lotargo/pocket-nes).

## Why 8-Bit Gave Way to 16-Bit Sega

The 16-bit library plays in a different league: fighters like *Mortal Kombat II*, fast platformers like *Sonic the Hedgehog*, *Streets of Rage 2*, and *Comix Zone*, plus a lively modern homebrew port scene. For games like *Mortal Kombat II* or *Comix Zone*, three face buttons are not enough. You want the classic 6-button Sega layout: `A / B / C` on the bottom row, `X / Y / Z` on top, plus `START` and `MODE`.

Instead of writing a custom emulator, **Pocket 16-Bit** pairs `nostalgist` with the `genesis_plus_gx_libretro` WebAssembly core. The Angular 21 app builds into plain static files (`ng build --output-mode=static --base-href=./`), loading the core and cartridges straight in the browser. Ten games ship ready to play in `public/roms/catalog.json`: six homebrew releases and ports (*Fix-It Felix Jr.*, *Old Towers*, *Cave Story MD*, *IK+ Deluxe*, *Mega Cheril Perils*, *Papi Commando Remix*) alongside four classics (*Mortal Kombat II*, *Sonic the Hedgehog*, *Streets of Rage 2*, *Comix Zone*).

You can also drag and drop your own `.bin`, `.md`, `.gen`, or `.smd` cartridges (plus `.sms` and `.gg` for 8-bit Sega systems). A ROM parser checks file size bounds (16 KB to 16 MB), detects 512-byte `.smd` copier headers, or validates the standard Sega header at `0x100..0x1FF` to read the game title and `JP / US / EU` region flags before storing the cartridge locally in `IndexedDB`. Quick saves (`Save / Load State`) live in `IndexedDB` right next to it.

## From Concept Banner to Blender and Three.js

The shell geometry did not start from dry engineering drawings. Early on, a studio banner established the look: a rounded matte-grey ergonomic 6-button handheld with dark `X / Y / Z` buttons above rich violet `A / B / C` buttons. Once that silhouette clicked, the entire console was rebuilt in Blender 5.2 (`docs/pocket-16bit.blend`) to match the artwork and exported to `public/models/pocket-16bit.glb`.

![Concept illustration transitioning from a 3D wireframe and exploded controls to the live browser handheld](assets/blender-to-webgl.jpg "From 3D mesh topology and separate buttons to the interactive WebGL console")

Rather than a static prop, the model is rigged as named interactive nodes for `Three.js`: `Btn_A` through `Btn_Z`, `Btn_START`, `Btn_MODE`, `Dpad_Cross`, shoulder triggers `Shoulder_L` and `Shoulder_R`, and `ScreenSurface`. When you press keys on a keyboard, use a gamepad, or click directly on the 3D shell via raycasting, the buttons travel inward (`0.010` units) and the D-pad tilts up to `0.14` radians toward the pressed direction. `Shoulder_L` acts as HOME/Pause, `Shoulder_R` toggles fullscreen, and you can even click rows inside the 3D cartridge menu itself.

Physical animation exposed a few subtle geometry bugs along the way. On early builds, deep presses caused the edges of buttons `A` and `X` to clip into the angled bezel, which required deepening the pockets and sculpting socket ribs in Blender. I also added a procedural `256×256` ABS plastic grain bump map to `Mat_Shell_Grey` so the grey shell catches light like textured plastic rather than flat shading.

Getting live frames onto the 3D screen follows a pragmatic path: `SegaEngine` wraps `getContext` on the emulator's canvas to force `preserveDrawingBuffer: true` so WebGL keeps the rendered frame intact. On every `requestAnimationFrame` outside Angular's zone (`ngZone.runOutsideAngular`), `renderConsoleScreen2D` draws either the home menu, pause overlay, or live emulator canvas onto a `640×480` (4:3) offscreen canvas, and `THREE.CanvasTexture` pushes it straight onto the 3D display.

## One GLSL CRT Shader for Both 3D and Fullscreen

I did not want the CRT glass effect to exist only on the 3D handheld and vanish into raw unfiltered pixels the moment you enter fullscreen. So `src/app/sega/crt-shader.ts` defines a single shared `CRT_FRAGMENT_SHADER` used in two places:

1. Inside `Three.js` via `THREE.ShaderMaterial` on the 3D console screen.
2. In fullscreen and mobile touch layouts via a lightweight standalone WebGL1 runner (`FullscreenCrtGlRenderer`) layered over the emulator canvas.

![Macro concept close-up of the Pocket 16-Bit curved CRT display and six tactile buttons](assets/crt-shader-closeup.jpg "Curved CRT shader with 224p scanlines, subtle phosphor bloom, and the 6-button cluster")

The shader keeps pixels readable while adding genuine CRT character: subtle barrel curvature with smooth bezel edge falloff, beam-modulated 224p horizontal scanlines, a 5-tap phosphor halation bloom on bright highlights, a gentle RGB aperture-grille subpixel mask, and soft corner vignetting. You can toggle the CRT effect live at any time with the `CRT` button.

## Keyboard, PS4/Xbox Gamepads, and Mobile Multitouch

Input handling turned up a neat quirk in `Nostalgist` 0.23.0: its internal key map swaps `num*` and `keypad*` names compared to RetroArch's `Digit*` and `Numpad*` codes. To keep bindings reliable, the engine binds to a dedicated non-colliding set of RetroArch keys (`insert`, `home`, `pageup`, `pagedown`, `end`, `add`, `subtract`, and so on), while user-facing keyboard mappings in `localStorage` can be rebound freely and automatically swap keys if two buttons collide.

Plug-and-play controller support runs through the W3C Gamepad API. Connect a **PS4 DualShock 4**, **PS5 DualSense**, or **Xbox (One / Series / 360)** controller and the UI automatically detects the profile, switches button labels (`□ / ✕ / ○ / △` and `L1 / R1` or `X / A / B / Y` and `LB / RB`), and maps all six Mega Drive buttons plus analog stick and D-pad.

![Concept illustration of mobile landscape touch play alongside a wireless console gamepad](assets/mobile-touch-play.jpg "Multitouch controls on a phone alongside PlayStation and Xbox gamepad support")

Mobile touch play got its own dedicated `TouchGamepad` built on pointer capture:

- **8-sector D-pad** with a radial deadzone and axis hysteresis so sliding into diagonals feels natural without thumb jitter.
- **Sliding face buttons across `A/B/C` and `X/Y/Z`**: your thumb can glide from one button to the next with a slight stickiness bonus on the active button so midpoints do not flicker.
- **40 ms minimum tap window**: ultra-quick taps that start and end between two 60 Hz emulator frames are held briefly up to 40 ms so jumps and punches always register.
- **Haptics and WebKit safety**: optional Vibration API feedback, automatic pause on tab/app switch (`visibilitychange`), and CSS `transform: scale(...)` presentation scaling on touch devices so mobile WebKit does not black out a running WebGL canvas on resize.

## Where It Stands

**Pocket 16-Bit** runs entirely client-side with zero backend, keeps your custom ROMs and save states in `IndexedDB`, and compiles cleanly to static files for GitHub Pages. Everything described here - the Blender-modeled 3D console, shared GLSL CRT shader, 10 built-in games, custom ROM imports, gamepad profiles, and mobile multitouch - is already live in the main branch.

You can try it straight in your browser: [launch Pocket 16-Bit](https://lotargo.github.io/pocket-nes/) or explore the [source code and Blender model on GitHub](https://github.com/Lotargo/pocket-nes).

## What Is Next: From PS1 to PS4 in the Browser

Stopping at 16-bit is not the plan. Next up is gradually bringing newer console generations into the browser: starting with **PS1**, then **PS2**, and as the icing on the cake, **PS3** and **PS4** emulation.

![Concept illustration of running a 3D game inside a Smart TV browser with a wireless gamepad and smartphone on the table and no standalone console](assets/browser-next-gen.jpg "Future direction: just a Smart TV or smartphone, a browser, and a gamepad, with no console hardware")

It is fair to ask what the point is when anyone can download a desktop emulator and run it on a PC. That is kind of the whole point: anyone can install a native app on a PC, whereas launching a game with no emulator installed - simply by opening a static website with zero server logic - is a much more interesting engineering challenge.

To be clear, this does not replace cloud gaming. The browser acts strictly as a bridge, while the user's own hardware - whether a smartphone or a desktop - carries the entire workload. On weaker hardware a demanding console will stutter, while on faster hardware it can run smoothly without a single hitch. Networked multiplayer is also not something you can pull off cleanly under this model without significant latency.

Where it shines is letting you launch your favorite game on almost anything with a modern browser. Picture a new smart TV packed with capable hardware or a recent smartphone: you just open the site, pair a gamepad if you want one, and play. There is no emulator software to install - at most, you load a game image from your own device if it is not bundled in the repository.
