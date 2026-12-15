# Reticublox Builder

Design 3D-printable **node** and **linker** blocks that snap together with magnets into physical models of
covalent organic frameworks (COFs) and metal–organic frameworks (MOFs).

## Tutorial
**[Reticublox tutorial](https://ronsmaldone.github.io/reticublox/tutorial/)**: a step-by-step guide with screenshots, a 7-minute narrated video (with captions), and classroom activities with teacher notes. It's in [`tutorial/`](tutorial/), and the **Tutorial ▾** menu at the top of the app (in both tabs) opens the written tutorial or the video.

## Model builder and Movies
The top of the window has two sections. **Model builder** is where you design the model and its parts, in one of two tabs that set how much you see. **Simple** (the default) has the demo models, the four-step builder, the 3D view (block or assembled model, and size) and the parts to print with their downloads and print list. **Advanced** is the full interface: building from a CIF, any RCSR net, opening and saving build packages, editing blocks, styles and colors, perspective and orthographic cameras, saving images, and print and magnet settings. Switching tabs never changes the model.

**Session ▾** (top right, in every tab) keeps your work:

- **Autosave:** your work is saved in the browser as you go, so it is still there after a reload or the next day (same browser, same computer). Each visit is kept as its own entry under **Recent visits**, the last 10 of them.
- **Save in this browser…** keeps the current session under a name until you delete it.
- **Save session to a file…** downloads everything (the build, the parts, colors and style, print and magnet settings, the movie with its labels, and the camera) as a `.reticublox-session.json` file to keep, copy to another computer, hand in, or share. **Open a session file…** opens one, and it also opens build packages (`.reticublox.json`).
- Opening a session replaces the current work, which is autosaved first, so you can always go back. **Start over** gives a clean slate the same way. Any entry in the history can also be saved to a file (⤓) or deleted (✕).

The history stays in the browser on that computer only. It isn't shared with other browsers, private windows or the desktop app, so use a session file to move work between them.

**Movies** makes a movie of the model on screen, for lessons and talks:

- **Steps** play one after another, each from where the last one left the camera: **Turn** (round the vertical axis, any angle), **Tilt** (look from higher or lower), **Zoom** (in or out by a factor), **Fly to view** (a view you set up in the 3D view and save with one click), **Pause**, and **Build up** (the blocks appear one by one, from the middle outwards, each linker as soon as both its nodes are there; a movie with this step starts from an empty view). Steps can be reordered or removed, and each has its own time in seconds.
- **Ready-made movies:** a turntable, build-up-then-turn, zoom in and look around, and a tilt-and-turn tour.
- **Position the model:** **Look along X, Y or Z** puts the camera straight along that axis, centred on the model (as built), and **−1° / +1°** turn the model about x, y or z one degree at a time (hold a button to keep turning). The panel shows the turn; **Reset** undoes it. Saved views (the start view and **Fly to view**) include the turn, and flying to a view turns the model smoothly. The Model builder has the same buttons under **✥ Position** above the 3D view (for the assembled model and for a single block); it keeps its own turn, separate from the movie's, and saved images use it.
- **Labels and captions:** **+ Label nodes** and **+ Label linkers** put a label on every node or linker (its part name, or your own text, such as a chemical name; with several kinds of node, pick which), **+ Label one block…** labels the block you click in the 3D view, and **+ Caption** adds text at a fixed place on screen (top, bottom, a corner or the middle) for titles and explanations. Each has a size and an optional time to show (from and until, in seconds). **Chemical subscripts** (on by default) writes a number after a letter or bracket as a subscript, so Zn4O(CO2)6 shows as Zn₄O(CO₂)₆ (MOF-5 and UiO-66 are left alone). Block labels follow the model as it turns, zooms and builds up. Labels are drawn in the 3D view itself, so the recorded video has them.
- **Start:** from the view on screen, or from a saved view.
- **Preview** plays it in the 3D view. **Record movie** records the 3D view while it plays and saves an MP4 (desktop app, Chrome, Edge, Safari) or a WebM video, at screen size or 2–3× sharper, at 24, 30 or 60 frames per second, with or without the floor grid. Everything shown in the view is recorded: Exact parts or the simple sketch, colors and finish from Style, perspective or orthographic camera, the lime magnet pockets. The movie's steps are remembered for next time.
- **Background → Transparent** records the model with no background, to lay over slides or other video. **Save as** chooses:
  | Format | How it's made | Where it works |
  |---|---|---|
  | WebM video with transparency (VP9) | recorded in real time, like a normal movie (desktop app, Chrome, Edge) | Chrome, Edge, web pages, DaVinci Resolve, OBS |
  | PNG frames (ZIP) | every frame drawn exactly, with an alpha channel (any browser) | any video editor as an image sequence (After Effects, Premiere Pro, DaVinci Resolve, Motion); the README in the ZIP gives the ffmpeg command for a ProRes 4444 .mov (Final Cut Pro, Keynote, iMovie) |

  MP4 can't hold transparency, so a transparent movie is never MP4. Safari and Firefox save PNG frames, and so does any computer whose video encoder can't record a transparent WebM (some Intel Macs): the app notices and saves PNG frames instead.

## Use it online
**https://ronsmaldone.github.io/reticublox/** runs in any modern browser (Chrome, Edge, Firefox or Safari) on Mac, Windows or Linux, with nothing to install. Your parts and settings are saved in that browser.

## Download
Both apps are on the [latest release](https://github.com/ronsmaldone/reticublox/releases/latest) page and work without an internet connection.

- **Mac:** download `Reticublox-mac-arm64.zip` (Apple Silicon, M1 and later) or `Reticublox-mac-x64.zip` (Intel Macs), unzip it and drag Reticublox to Applications. The first time, right-click the app and choose **Open**.
- **Windows 10 and 11:** download `Reticublox-win-x64.zip` (almost every PC) or `Reticublox-win-arm64.zip` (Windows on ARM: Surface Pro X / 11, Snapdragon laptops). Right-click the zip, choose **Extract All…**, move the `Reticublox` folder somewhere permanent (for example Documents) and double-click `Reticublox.exe` inside it. The first time, Windows SmartScreen may say "Windows protected your PC": click **More info**, then **Run anyway**. To pin it, right-click `Reticublox.exe` → **Show more options** → **Pin to Start** or **Pin to taskbar**.

Linux can run it from the source code; see below.

## Run it

```bash
cd reticublox
python3 serve.py
```

This opens http://localhost:8765 in your browser. Everything runs locally. The libraries are in `vendor/`, so you don't need an internet connection. Opening `index.html` directly (`file://`) won't work, because WebAssembly modules need to be served over HTTP.

## Desktop app (Mac and Windows)
### Mac
`desktop/build-mac.sh` builds a standalone Mac app. It doesn't need Python, a server or an internet connection: drag it to Applications and open it like any other app. There are two builds, each with a zip for sharing:

| Mac | App | Zip |
|---|---|---|
| Apple Silicon (M1 and later) | `dist/mac-arm64/Reticublox.app` | `dist/Reticublox-mac-arm64.zip` |
| Intel | `dist/mac-x64/Reticublox.app` | `dist/Reticublox-mac-x64.zip` |

To see which one a Mac needs, open  → About This Mac: **Chip** means Apple Silicon and **Processor** means Intel. The Intel build also runs on Apple Silicon through Rosetta, but more slowly.

- **First launch:** the app is signed ad hoc, not with a paid Apple Developer ID, so macOS says it's from an unidentified developer. Right-click the app and choose **Open**, then **Open** again. You only need to do this once per Mac. If macOS says the app "is damaged", run `xattr -cr /Applications/Reticublox.app` once; this happens to apps downloaded through some browsers or mail clients.
- **Saved work:** the app keeps its own parts and settings, separate from the browser version.
- **Rebuilding after changes to the web app:** run `desktop/build-mac.sh`, or `desktop/build-mac.sh x64` for Intel Macs.
  - The first build downloads Electron's prebuilt Mac app (about 105 MB) from GitHub into `desktop/.cache/`. Node.js isn't needed.
  - To check a fresh build without opening a window, run `RETICUBLOX_SELFTEST=1 dist/mac-arm64/Reticublox.app/Contents/MacOS/Reticublox`.

### Windows
`desktop/build-win.sh` builds the Windows app on a Mac. It doesn't need Windows, Wine or Node.js:

| Windows PC | Program | Zip |
|---|---|---|
| Intel or AMD (x64), almost every PC | `dist/win-x64/Reticublox/Reticublox.exe` | `dist/Reticublox-win-x64.zip` |
| ARM (Surface Pro X / 11, Snapdragon laptops) | `dist/win-arm64/Reticublox/Reticublox.exe` | `dist/Reticublox-win-arm64.zip` |

To see which one a PC needs, open Settings → System → About: **System type** says x64-based or ARM-based. The x64 build also runs on ARM PCs through emulation, but more slowly.

- **How it's built:** the script unpacks Electron's prebuilt Windows app (about 115 MB, downloaded once from GitHub into `desktop/.cache/`), puts the web app in `resources/app`, renames `electron.exe` to `Reticublox.exe`, and runs `desktop/winres.py`. That script writes Reticublox's icon, name and version into the .exe, so Explorer, the taskbar and Task Manager show Reticublox.
- **First launch:** the app isn't signed with a paid code-signing certificate, so SmartScreen may warn the first time; **More info** → **Run anyway**.
- **The app is a folder:** `Reticublox.exe` needs the files next to it, so keep the whole folder together. There's no installer and nothing is written outside the folder except the app's saved work (in `%APPDATA%\Reticublox`).

### Both
- **Files:** `desktop/main.cjs` is the app window. It serves the files from inside the app on a private `app://` address, because WebAssembly needs a real origin. `desktop/icon.svg`, `desktop/icon.icns` (Mac) and `desktop/icon.png` (Windows) are the app icon.

## Building a model in four steps

The left panel walks you through four steps. Each finished step collapses to a one-line summary; click it to change your choice.

1. **Framework type: MOF or COF.** This sets which example structures are suggested. The metal-cluster (SBU) option appears only for MOFs.
2. **Dimensionality: 2D or 3D.**
3. **Topology.** Browse **by net** or **by space group** (plane group for 2D layers). Each net shows its space group, connectivity and real MOF or COF examples. Nets with examples for your framework type are listed first.
   - 2D nets: sql, hcb, kgm, hxl, kgd
   - 3D nets: dia, pcu, bcu, fcu, nbo, tbo, ctn, bor, pts (two variants), stp, srs, acs, sod, cdmof (the 4,8-connected net of CD-MOF-1, from its crystal structure; it is not in the RCSR) and mof74 (Mg²⁺ ions and dobdc⁴⁻ of MOF-74 as a 4,8-connected net, from the Mg₂(dobdc) crystal structure)
4. **Building blocks.**
   - First choose whether nodes connect **through a linker** or **directly node–node**. Direct bonding is only offered for nets where it works, and the app sets a sensible default.
   - There is one card per node type, plus one for the linker. Each card can be:
     - **Generic:** the shape comes from the topology, with arms exactly along the net's edges. You set the arm length (or linker length) and the number of bulges.
     - **Molecule:** pick one of the suggested building blocks, type a SMILES, draw one in the built-in editor, or **import a 3D structure** from another program (see below). Reactive groups (CHO, NH₂, COOH, B(OH)₂, nitrile, pyridyl, `*` atoms) are detected automatically. Click an atom in the drawing to make it a connection point, and click it again to remove it. The chosen points are also listed under the drawing, each with an × to remove it, plus **Clear all**.
     - **Metal cluster (SBU), MOFs only:** paddlewheel, Zn₄O, M₃O trimer, Zr₆ (12-c or 8-c), or a tetrahedral centre. Only clusters with the right connectivity can be chosen.
   - A Molecule card can be printed two ways (**Print as**):
     - **Reticular block:** hub, arms and ring bulges, which is the molecule reduced to its topology.
     - **Molecular model:** the actual atoms and bonds of the drawn structure, with a magnet fitting at each connection point. See below.
   - **Magnets meet at** (when a card is a molecule or metal cluster) sets where the magnets sit along each linkage, and so how long each block's arms are, in proportion to the real molecules:
     - **Middle of a single bond** (the default): the middle of a single bond beside each linkage, as in a model cut from a crystal: a carboxylate's C–C bond, the B–C bond beside a boron ring, an imine C=N, a metal–N bond.
     - **Bond made in synthesis:** the bonds made when the framework forms: carboxylate O–metal (the linker keeps its whole carboxylate), and the B–O bonds of a boronate ester (between its two O's and the B). Imine and metal–N linkages are the same either way.
     - Arms shorter than the printable minimum are lengthened, so small blocks keep their minimum size either way.
   - Every card says whether its block fits the net. For molecules and SBUs, **Arm directions → Match the net** (the default) snaps the arms onto the net's exact angles. The molecule still sets the arm lengths and ring bulges.
   - Press **Build model & parts**. This makes the parts list, the assembled 3D preview, and a bill of materials with magnet polarities.

## Demo models for teaching

Ready-made build packages of well-known frameworks, each one cage or unit that a class can print and put together. Choose one from **Demo model** at the top of the builder; it builds the parts and shows the assembled cage. The files are in [`examples/`](examples/).

Each demo comes in two modes, with the same cage and the same counts:

- **Generic net blocks:** compact *reticular blocks* (6 mm per Å) that show the net: nodes with arms along its edges, linkers as rods with a bulge per ring. Quick to print, and the clearest way to show how a framework is built from nodes and linkers.
- **Molecular model from the crystal structure:** the framework's real crystal structure (CIF) cut into its building blocks, every block the actual molecule or metal cluster with its atoms and bonds (9 mm per Å). Each block sits exactly as in the crystal, and the magnets meet in the middle of each bond that links two blocks, so the assembled cage has the crystal's own bond lengths and angles. These look like the chemistry, and can be printed in several colors (one per element, see *Multicolor printing*); they take longer to print.

Mg-MOF-74 also has a third mode, **Molecular model with CO₂ on the open metal sites**: the same molecular model with a CO₂ molecule on every Mg²⁺, bound end-on through one oxygen as in the neutron diffraction structure of CO₂-loaded Mg₂(dobdc).

Both use the default print settings (6 × 3 mm magnets), with the magnets in the middle of a single bond beside each linkage. **Magnets meet at → Bond made in synthesis** (in step 4 for the generic blocks, and in *Size and build* for the molecular models) moves them to the bonds made when the framework forms instead: the metal–O bonds of each carboxylate in MOF-5, HKUST-1 and UiO-66, and the B–O bonds of each boronate ester in COF-5 and COF-108. ZIF-8, COF-300 and CD-MOF-1 are the same either way. Mg-MOF-74 is a rod MOF and is always cut at its Mg–O bonds (see *Rod MOFs* below). After loading you can change the scale (lower it for smaller pieces), any card's style, or the Size menu to show more of the framework.

**Magnets:** *all pockets* fills every magnet pocket in every print; *at joints* is the minimum for the joints inside the cage (blocks on the outside of a cage have arms pointing outwards with no partner). Glue each magnet in with the pole shown: in a framework with linkers, every node has **N** facing out and every linker **S** facing out, so a node only ever sticks to a linker. Where nodes bond directly (HKUST-1, COF-108), the two kinds of node have opposite poles.

| Demo | Net | Unit | Nodes to print | Linkers to print | Prints | Magnets: all pockets (at joints) |
|---|---|---|---|---|---|---|
| MOF-5 (IRMOF-1) | pcu | cubic cage | 8 × Zn₄O(CO₂)₆ (6-c, N-out) | 12 × BDC (S-out) | 20 | 72 (48) |
| ZIF-8 | sod | sodalite (β) cage | 24 × Zn²⁺ (4-c, N-out) | 36 × 2-methylimidazolate (S-out) | 60 | 168 (144) |
| HKUST-1 | tbo | small octahedral cage | 6 × Cu₂ paddlewheel (4-c, S-out) + 4 × BTC (3-c, N-out) | none (direct) | 10 | 36 (24) |
| UiO-66 | fcu | octahedral cage | 6 × Zr₆ cluster (12-c, N-out) | 12 × BDC (S-out) | 18 | 96 (48) |
| COF-5 | hcb | one hexagonal pore | 6 × HHTP (3-c, N-out) | 6 × BDBA (S-out) | 12 | 30 (24) |
| COF-108 | bor | small cage | 6 × TBPM (4-c, S-out) + 4 × HHTP (3-c, N-out) | none (direct) | 10 | 36 (24) |
| COF-300 | dia | adamantane cage | 10 × TAM (4-c, N-out) | 12 × terephthalaldehyde (S-out) | 22 | 64 (48) |
| CD-MOF-1 | cdmof | (γ-CD)₆ cube | 6 × γ-cyclodextrin (8-c, N-out) + 12 × K⁺ (4-c, S-out) | none (direct) | 18 | 96 (48) |
| Mg-MOF-74 | mof74 | one hexagonal channel | 18 × Mg²⁺ (4-c, N-out) + 12 × dobdc⁴⁻ (8-c, S-out) | none (direct) | 30 | 168 (96) |

Printed sizes (longest dimension), **generic net blocks:** Zn₄O 47 mm, Zr₆ 63 mm, Cu₂ paddlewheel 43 mm, Zn²⁺ 37 mm, BTC 40 mm, HHTP 74 mm, TBPM 55 mm, TAM 69 mm, γ-cyclodextrin 87 mm, K⁺ 35 mm, dobdc⁴⁻ 102 mm, Mg²⁺ 35 mm; the linkers are 35–41 mm long and 14 mm thick.

**Molecular models** (9 mm per Å), size and PLA per piece:

| Demo | Node(s) | Linker |
|---|---|---|
| MOF-5 | Zn₄O(CO₂)₆: 78 mm, 34 g | C₆H₄: 38 mm, 7 g |
| ZIF-8 | Zn: 20 mm, 2 g | 2-methylimidazolate: 40 mm, 7 g |
| HKUST-1 | Cu₂(CO₂)₄ paddlewheel: 49 mm, 20 g; BTC core: 34 mm, 7 g | none |
| UiO-66 | Zr₆O₄(OH)₄(CO₂)₁₂: 74 mm, 103 g | C₆H₄: 35 mm, 7 g |
| COF-5 | HHTP with its three boronate ester rings: 105 mm, 33 g | C₆H₄: 38 mm, 7 g |
| COF-108 | tetraphenylmethane core of TBPM: 71 mm, 30 g; HHTP with its boronate ester rings: 82 mm, 33 g | none |
| COF-300 | TAM: 92 mm, 34 g | C₆H₄(CH)₂ (from terephthalaldehyde): 50 mm, 9 g |
| CD-MOF-1 (6 mm per Å) | γ-cyclodextrin: 105 mm, 80 g; K⁺: 18 mm, 1 g | none |
| Mg-MOF-74 | dobdc⁴⁻: 75 mm, 20 g; Mg²⁺: 19 mm, 2 g (with its CO₂: 44 mm, 5 g) | none |

For a smaller desk model, lower *Model scale* to 6–7 mm per Å (atoms then touch, which still prints well).

**Crystal structures** (in [`examples/cifs/`](examples/cifs/)), from the [Crystallography Open Database](https://www.crystallography.net) (CC0, public domain) and the [CURATED COFs](https://github.com/danieleongari/CURATED-COFs) database (MIT licence), and for CD-MOF-1 the authors' deposition in the Cambridge Structural Database; the diffraction data were removed to keep the files small:

| Demo | Source | Structure from |
|---|---|---|
| MOF-5 | COD 1516287 | N. Lock et al., *J. Phys. Chem. C* 2010, 114, 16181 |
| ZIF-8 | COD 7111973 | O. Shekhah et al., *Chem. Commun.* 2014, 50, 2089 |
| HKUST-1 | COD 2300380 | A. A. Yakovenko et al., *J. Appl. Cryst.* 2013, 46, 346 |
| UiO-66 | COD 4512074 | S. Øien et al., *Cryst. Growth Des.* 2014, 14, 5370 |
| COF-5 | CURATED 05001N2 | A. P. Côté et al., *Science* 2005, 310, 1166 |
| COF-108 | CURATED 07013N3 | H. M. El-Kaderi et al., *Science* 2007, 316, 268 |
| COF-300 | CURATED 18132N3 | T. Ma et al., *Science* 2018, 361, 48 (single-crystal X-ray diffraction) |
| CD-MOF-1 | CSD LAJLAL | R. A. Smaldone et al., *Angew. Chem. Int. Ed.* 2010, 49, 8630 |
| Mg-MOF-74 (and + CO₂) | COD 1517475 | W. L. Queen et al., *Chem. Sci.* 2014, 5, 4569 (CO₂-loaded Mg₂(dobdc), neutron powder diffraction at 10 K; the plain models leave the CO₂ out) |

### How to assemble each demo

**MOF-5: one cube.** Each Zn₄O block has six arms along ±x, ±y, ±z.
1. Make a square: 4 Zn₄O blocks joined by 4 BDC linkers (this is one face of the cube).
2. Make a second square the same way.
3. Stand the second square above the first and join the corners with the last 4 BDC (the vertical edges). Each corner block keeps three arms pointing out of the cube.

**ZIF-8: one sodalite cage** (a truncated octahedron: 6 square faces, 8 hexagonal faces).
1. Make 6 square rings, each of 4 Zn blocks and 4 imidazolate linkers. Every Zn belongs to exactly one square.
2. Join the squares with the remaining 12 linkers so that every gap between them closes into a hexagon of 6 Zn and 6 linkers. Each Zn ends with one arm pointing out of the cage. The tetrahedral arms set the angles, so the squares can only fit together one way.

**HKUST-1: one small octahedral cage.** The 6 paddlewheels sit at the corners of an octahedron; the 4 BTC sit on alternate faces, each joined to 3 paddlewheels.
1. Join paddlewheels 1, 2 and 3 to BTC A.
2. Join paddlewheels 1, 4 and 5 to BTC B.
3. Join paddlewheels 2, 4 and 6 to BTC C.
4. Join paddlewheels 3, 5 and 6 to BTC D. Every pair of BTC shares one paddlewheel; each paddlewheel keeps two arms pointing out.

**UiO-66: one octahedral cage.** The 6 Zr₆ clusters sit at the corners of an octahedron; the 12 BDC run along its edges.
1. Make the equator: a square of 4 Zr₆ and 4 BDC.
2. Add a Zr₆ above the square and join it to all four corners with 4 BDC.
3. Do the same below with the last Zr₆ and 4 BDC. Each Zr₆ uses 4 of its 12 arms; the other 8 point out of the cage.

**COF-5: one hexagonal pore.**
1. Join 6 HHTP and 6 BDBA alternately into a hexagon. Each HHTP uses two arms; its third arm points out of the pore, ready for the next pore.
2. To show the layered structure, print a second hexagon with *Layer stacking magnets* on (eclipsed, AA) and stack it on the first.

**COF-108: one small cage.** The same arrangement as HKUST-1: 6 TBPM at the corners of an octahedron and 4 HHTP on alternate faces.
1. Join TBPM 1, 2 and 3 to HHTP A.
2. Join TBPM 1, 4 and 5 to HHTP B.
3. Join TBPM 2, 4 and 6 to HHTP C.
4. Join TBPM 3, 5 and 6 to HHTP D. Each tetrahedral TBPM keeps two arms pointing out.

**COF-300: one adamantane cage** (like the carbon skeleton of adamantane, C₁₀H₁₆).
1. Make a six-membered ring of 6 TAM and 6 linkers. The tetrahedral arms make it pucker into a chair.
2. Three alternate TAM in the ring have a free arm pointing up. Join a linker and a new TAM to each of them (3 linkers, 3 TAM).
3. Join those three new TAM to one last TAM on top with 3 linkers. The real COF-300 has five of these diamond nets woven through each other; one cage shows the building unit.

**CD-MOF-1: one (γ-CD)₆ cube.** The 6 γ-cyclodextrins sit on the faces of a cube, and a K⁺ ion sits on each of the cube's 12 edges, joining the two γ-cyclodextrins that meet there.
1. Make the middle band: 4 γ-CD in a ring, joined by 4 K⁺.
2. Put a fifth γ-CD on top and join it to each of the 4 below with a K⁺ (4 K⁺).
3. Do the same underneath with the last γ-CD and 4 K⁺. Each K⁺ keeps two arms pointing out of the cube, towards the next cubes of the framework.

**Mg-MOF-74: one hexagonal channel,** one repeat (6.9 Å) long. Six short pieces of the Mg²⁺ rods sit at the corners of a hexagon, joined by the dobdc⁴⁻ walls.
1. Make the six corners. Each corner is 3 Mg²⁺ joined to one dobdc⁴⁻ that points away from the channel (towards the next channel of the honeycomb).
2. Join the corners into a hexagon with the other 6 dobdc⁴⁻, one per wall. Each wall dobdc⁴⁻ joins the two corners on either side of it; going round the channel, the walls sit alternately a little higher and lower, following the helices of the rods.
3. The molecular model has two mirror-image Mg²⁺ pieces (the print list asks for 9 of each): mirror the part in the slicer for the second 9. With CO₂, every CO₂ points into the channel.

### Making your own packages

**Save…** next to *Demo model* saves the current Build-from-scratch model as a `.reticublox.json` package: the net, each block (preset molecule, SBU, or generic settings), the scale, the unit or number of cells, block edits and layer stacking. **📂 Open Reticublox session…** loads one (or a saved session), and **📂 Open CIF…** starts a model from a crystal structure. To make a demo unit like the ones above, pick a net, set up the blocks, and edit the model down to one cage with **✎ Edit blocks** before saving.

A package lists blocks by name, so it stays small and readable. A molecular-model package instead names a CIF (`"builder": "cif", "cif": "cifs/mof5.cif"`) or holds its text (`"cifText"`), with the scale and the unit. A generic package looks like this:

```json
{ "format": "reticublox-package", "version": 1, "name": "MOF-5 (IRMOF-1) — one cubic cage",
  "cls": "mof", "dim": 3, "net": "pcu", "mode": "linker", "scale": 6,
  "slots": { "v:A": { "source": "sbu", "sbu": "Zn₄O(CO₂)₆ — MOF-5 (6-c octahedral)", "style": "block" },
             "edge": { "source": "molecule", "preset": "Terephthalic acid (BDC)", "style": "block" } },
  "unit": { "centre": [0.5, 0.5, 0.5], "radius": 0.886, "label": "one cubic cage" } }
```

`unit` picks the nodes within `radius` (in net edge lengths) of `centre` (fractional coordinates of the net's cell), or lists them as `keys`. A package can also give `"cages": 4` (that many copies of the unit) or, instead of a unit, `"grid": [3, 2, 1]` (a × b × c cells).

### Size of the assembled model
The **Size** menu above the 3D view picks how much of the framework to show and print: the demo's own cage or pore, or 1–4 cells (n × n × n). In the **Advanced** tab it also offers:
- **2, 3, 4, 6 or 8 cages** (or pores, channels…): copies of the demo's unit placed where the net repeats, grown side by side as compactly as possible (2 pcu cages share a face, 4 make a 2 × 2 square, 8 a 2 × 2 × 2 cube). A copy that shares nodes with the ones before it comes first, so channels sit side by side rather than end to end; units that share no nodes (CD-MOF-1's cubes) are joined through their links.
- **Cells a × b × c…**: any block of cells, 1–6 along each axis (a × b for a layer), for example 3 × 1 × 1 for a row.

Changing the size clears block edits (✎ Edit blocks), which belong to the old size.

## Block styles (generic blocks)
Each generic card in **Build from scratch** has a **Style** choice:

| Block | Styles |
|---|---|
| Node | **Hub & arms**: a hub sphere with rods, optional ring bulges and flared magnet ends.<br>**Sphere**: one ball with a small flat facet and magnet at each connection, for ball-and-stick models. Its size is set by "Centre → magnet face" (16 mm gives a 35 mm ball). |
| Linker | **Ring bulges**: a rod with one bulge per aromatic ring.<br>**Straight rod**, with either end:<br>· **Plain**: a uniform round rod with a magnet flush in each end.<br>· **Flanged**: a thinner rod that flares out round the magnet at each end, like the node arms. |

No block has a flat side: every piece is round all over. Linkers print standing on one magnet end. Planar nodes and flat molecular models print lying flat on their round underside (use a brim). Sphere nodes and 3D pieces print with tree supports.

## Multicolor printing (blocks with atoms)

Blocks made of atoms (molecular models, model-style SBUs and every block from a CIF) can be printed in several colors, like a ball-and-stick model:

- **3MF** in the parts list downloads a multicolor print: one object made of one part per color. PrusaSlicer, Bambu Studio and OrcaSlicer load it as a single multi-part object, and you choose a filament for each part.
- **How it is split:** each atom is its own color, and each bond is split where its two atom spheres meet (half and half). The magnet fittings (rods and flares) are a part of their own, light gray by default. In blocks from a CIF the magnet joint is the linking bond itself, so each half takes its atom's color.
- **Colors:** open **🎨 Style** → *Atoms · multicolor printing*. Elements start in the usual CPK-style colors (C dark gray, N blue, O red, metals by element). Give two elements the same color to print them with one filament; the panel shows how many filament colors the block needs.
- **Preview:** *Color atoms by element* shows the block, and the exact-parts assembly, in these colors.
- **Download all (ZIP)** also contains each atom block's 3MF, and one STL per color in a `_colors` folder. The STLs line up, for slicers that merge separate files into one multicolor object.

## Layer stacking (2D COFs and MOFs)

2D frameworks stack as sheets held together by non-covalent (π–π) stacking. To model this, turn on **Layer stacking magnets** in the last step of either builder (2D nets only). Each stacked block gets a post up and a post down, each ending in a flat magnet face: top magnets N-out, bottom magnets S-out. A layer's top magnets then snap onto the bottom magnets of the layer above.

- **Magnets on:** nodes, linkers, or both. In a linker-free net, nodes only.
- **Stacking register:** where the posts sit sets how each layer lies on the one below.
  - **Eclipsed (AA):** posts on the block's axis; layers sit straight on top of each other.
  - **Slipped (AA′):** the top post is offset by +½ slip and the bottom post by −½ slip, so every layer moves by the slip and the stack leans (inclined stacking).
  - **Serrated:** layers alternate between both posts at +½ slip and both at −½ slip, so the stack zig-zags.
  - **Antiparallel:** eclipsed, but every other layer is turned over: each block is turned 180° about an axis in the layer that puts its arms back on themselves (for a linker, the one that swaps its ends). Polar groups, bond directions and any buckling of the layer point opposite ways in neighbouring layers. The upside-down layers use a "· turned over" print of each stacked block: the same shape, with its stacking magnets fitted the other way round (S-out where the normal print has N-out), so every stacking magnet still attracts. A block whose arms aren't symmetric enough to turn over in place stays the same way up, with a note.
- **Slip** (mm) and **slip direction** (degrees from the net's *a* axis) set the offset. For a CIF, the box also gives them in Å at the model scale.
- **Layer spacing** (mm): leave it blank for the smallest spacing at which the blocks clear each other. For thick molecular blocks this is more than the real 3.3–3.6 Å interlayer distance.
- **Layers in the model:** how many layers the preview and the bill of materials show.

**Print variants:** blocks sit in a net at different turns (in hcb, the two nodes point opposite ways), and the slip has to be the same everywhere in a layer. So a slipped or serrated stack needs several versions of a block, with the posts in different places. The app makes them automatically ("· stack a", "· stack b", …), and the bill of materials says how many of each to print. Eclipsed stacking needs only one version of each block; antiparallel needs the normal and the "turned over" version.

Stacked blocks print standing on their lower post, whose magnet end is flat, with tree supports under the arms. Changing any stacking setting rebuilds the parts.

## How molecules become blocks
- **Arm length** is the distance from the core centre to the point of extension, plus an *extension*. The extension is half of the bond made on assembly; for example, 0.64 Å for an imine. Scale is set in mm per Å (default 6).
- **Bulges**: a ring whose centre lies on an arm becomes a sphere at that position. A ring at the centre becomes the hub.
- **3D cores**: 2D drawings flatten 3D molecules. When a quaternary sp³ C or Si sits at the centre (as in TAM), the app switches to tetrahedral geometry and equalises the arms. For any other shape, use the **Arm directions** setting.
- If an arm is too short to hold a magnet, it's lengthened to the printable minimum, and the app tells you.

## Molecular models
Set a Molecule card's **Print as** to **Molecular model** to print the molecule itself as a stick model. You can still use Generic cards (and SBU cards) for the other parts, so molecules and topology blocks can be mixed in one model.
- **Atom style:** choose **Stick**, **Ball & stick** or **Space-filling** under *Atoms* (on the card, in *Size and build* for a CIF, or in the 🎨 Style panel). The choice applies to every molecular model, and the parts are rebuilt straight away; block sizes and the assembly don't change.

  | Style | Atoms | Bonds | Print |
  |---|---|---|---|
  | Stick | only rounded joints, as thick as the bonds | rods | lightest, most open |
  | Ball & stick (default) | spheres (*Atom radius* under Print settings, 5.5 mm by default; heavier atoms 15% larger) | rods | |
  | Space-filling | van der Waals radius × the model scale (carbon 1.7 Å → 17 mm at 10 mm per Å) | hidden inside the atoms | solid and heavy (a MOF-5 Zn₄O cluster ≈ 190 g); atoms are cut flat at every magnet face, and at the stacking faces of 2D layers, so blocks still meet face to face |
- **Bonds** are rods with the same radius as the block arms. No piece is cut flat (apart from the space-filling faces above): a flat molecule lies on its round underside (use a brim). Bond orders aren't shown and hydrogens are left out.
- **Magnet fittings** replace the reactive groups. Each fitting is a rod and flared magnet socket, and it stands for the bond made on assembly:
  - imine C=N for aldehydes and amines;
  - B–O for boronic acids;
  - triazine C–N for nitriles;
  - M–N for pyridyl groups;
  - metal–carboxylate coordination for carboxylic acids.
- Atoms that leave when the bond forms (the aldehyde O, the boronic acid OH groups, the nitrile N, `*` atoms) are greyed out in the drawing and not printed. Carboxylate O atoms stay, with the fitting between them where the metal binds.
- **Arm directions → Match the net**: the magnet faces sit exactly where a generic block's would, so molecules, generic blocks and SBUs all fit together.
  - **Flat (conjugated) molecules stay flat.** When the net's vertex is slightly pyramidal (BTC in tbo, 10°; TAPB in bor, 19.5°), the flat molecule sits a little off the vertex point, as it does in the real crystal. Only the magnet sockets tilt to meet the net's edges. The model still prints lying flat (round underside, use a brim): it's turned over so the sockets tilt upwards.
  - **A drawn sp³ centre (TAM, tetraphenylsilane) is opened up into a real tetrahedron.** Each arm is turned about the central atom. These models print with supports.
  - If a flat molecule can't reach the net (for example a square porphyrin in the rectangular *pts — tetrahedron kept ideal* variant), the card shows ⚠ and how far the fittings would have to bend.
- Every fitting is long enough for its flare to clear its atom. Because of that, molecular arms are usually a little longer than the chemistry alone would give.
- **Scale:** at 6 mm per Å, the atoms touch and rings close up. When you switch a card to Molecular model, the scale goes up to 10 mm per Å if it was lower. 9–12 mm per Å works well, and the card warns if atoms touch.
- The assembled-model preview shows each molecule posed at its site.
- **Metal clusters (SBU cards) can be molecular models too** (Print as → Molecular model). The metal core is printed as atoms and bonds: the Cu–Cu pair of a paddlewheel, Zn₄ around μ₄-O, M₃ around μ₃-O, the Zr₆ octahedron, or a single tetrahedral centre. Each magnet fitting stands for one carboxylate and forks from the metals it bridges (both Cu atoms in a paddlewheel, a Zn pair in Zn₄O). The carboxylate C and O atoms come with the linker model, so a BTC model plus a paddlewheel model assemble into the full Cu₂(O₂C)₄ unit. Cluster models are 3D and print with tree supports.

## Importing 3D structures
SMILES and drawings are flat, so molecules that are really twisted come out flat: in hexaphenylbenzene, for example, the six outer rings stand at 65–90° like a propeller. To keep the real shape, use **⤓ Import 3D structure…** on a Molecule card and choose a file exported from CrystalMaker, Mercury, Avogadro, VESTA, Materials Studio or similar.

| File | What is read |
|---|---|
| `.mol`, `.sdf` | Atoms, bonds and bond orders (the first molecule in the file). This is the most reliable format. |
| `.mol2` | Atoms, bonds and bond orders. |
| `.xyz`, `.pdb` | Atoms only. Bonds are found from the distances between atoms, and bond orders from the bond lengths and angles. Hydrogens are optional. |
| `.cif` | The atoms are expanded by the space-group symmetry and molecules are rebuilt across the cell edges. Bonds are then found as for `.xyz`. If the CIF has no list of symmetry operations, they are taken from its space-group name (standard setting). Where a disordered structure is split into alternatives (disorder groups), the first alternative is used. Other disordered sites with occupancy below 0.5 are skipped. |

- **The real 3D shape is kept,** including twisted rings and true bond angles.
  - **Match the net** turns the whole molecule onto its site without bending it. If its connection points don't quite match the net, the magnet fittings bend instead, and the card shows by how much.
  - Molecular models of non-flat molecules print with tree supports.
- **Connection points:** the reactive groups are found as usual. You can still click atoms in the drawing, which shows the molecule projected onto its best-fit plane.
- **Hydrogens** are left out, as for SMILES.
- **Metal atoms** are left out; use a Metal cluster card for the SBU. Importing a **MOF CIF** therefore gives you its organic linker.
  - A CIF of a COF, or any other endless covalent network, can't be split into one molecule here. Use **Start from a CIF** (below) instead.
- **Several molecules in one file** (for example solvent): the largest is used.
- **Flat files** (all z = 0) are read as a 2D structure, like a SMILES.
- Typing a SMILES, picking a preset or drawing replaces the imported structure.

## Starting from a CIF (whole COF or MOF)
The builder has two modes, switched at the top of the panel:

- **Build from scratch** (the four steps above) makes geometric, generic blocks from a chosen net, or from molecules you pick or draw.
- **Start from a CIF** takes a COF or MOF crystal structure, for example a geometry-optimised cell from Materials Studio or a MOF-5 CIF from CrystalMaker. It builds the framework exactly as it is in the crystal, and works out everything else itself:

1. **It rebuilds the bond network of the cell,** including the bonds that cross the cell edges and the metal–ligand bonds.
2. **It cuts the linkage bonds.**
   - **COFs:** imine C=N (also hydrazone and azine), the C–N bond of β-ketoenamines, and the B–C bond of a boron ring: a boronate ester C₂O₂B ring stays with its catechol (COF-5 gives an HHTP node with its three rings, and a C₆H₄ linker), and a boroxine B₃O₃ ring is a node of its own (COF-1, COF-102).
   - **MOFs:** each carboxylate's C–C bond, so the carboxylate stays with the metal cluster as the point of extension (MOF-5 gives a Zn₄O(CO₂)₆ SBU and a C₆H₄ linker). Also metal–N bonds of pyridyl and azolate linkers, and metal–O bonds to hydroxyl and ether oxygens (CD-MOF-1 gives K⁺ and γ-cyclodextrin blocks). Coordinated solvent (water on the metals) is left out.
   - Several bonds between the same two pieces (a K⁺ held by two oxygens of one cyclodextrin) make one connection, with a forked fitting.
   - **Rod MOFs** (MOF-74 / CPO-27): the metal ions and carboxylates form endless chains, so no single bond cuts the metal part into finite blocks. The importer notices and cuts every metal–O bond instead: each metal ion is its own block, joined to the linkers at the bonds made in synthesis (Mg-MOF-74 gives Mg²⁺ and dobdc⁴⁻ blocks). *Magnets meet at* is then not offered.
   - **Bound guests:** a molecule held by a single bond to the framework, such as CO₂ on an open metal site, is left out. When the CIF has one, **Size and build → Bound guests → Keep on the model** prints each one on the block it is bound to, placed as in the crystal (a partly occupied site is filled on every block).
3. **Each piece is one copy of a building block.** A piece with three or more linkages is a node (an SBU if it holds metals); one with two is a linker. Copies with the same formula are grouped, and the most typical copy of each is used.
4. **It finds the net** from how the nodes connect (its dimension and coordination sequences) and names it from the library, for example hcb. The model itself is always built on the crystal's own net: each block at its own position, turned as it is in the crystal.

It then shows what it found (the net, each node and linker with its formula, SMILES and fit), lets you set the model scale, and builds the parts and the assembled model. The two builders keep their own settings, so switching between them loses nothing.

Every block is a molecular model that **keeps the conformation from the file**: ring twists, side chains (alkyl and alkoxy chains are printed as computed) and any buckling of the layer. **The assembled model is the crystal, scaled up.** Where the magnets go is set under **Size and build → Magnets meet at** (shown when the framework has carboxylate or boronate ester linkages):

- **Middle of a single bond** (the default) cuts each link at one single bond beside the linkage (a carboxylate's C–C bond, the B–C bond beside a boronate ester), so the model is exact.
- **Bond made in synthesis** cuts at the bonds made when the framework forms (each carboxylate O–metal bond, so the linker keeps its whole carboxylate; both B–O bonds of a boronate ester). Each such link has two bonds sharing one magnet, so those two bonds bend a little where they meet.

In either case:

- **Magnets meet in the middle of each linking bond.** Each cut bond is printed as the bond rod it is, split at its midpoint, with a magnet pocket in each half: the N and C halves of an imine, the ring C and carboxylate C halves in a MOF, or the Zn and N halves in ZIF-8. Put together, every bond length and angle in the model is the crystal's, including the bonds between blocks.
- **Each copy is placed as it sits in the crystal.** The app finds how every copy of a block is turned relative to the printed one, matching its atoms and its bonds to its neighbours, so one printed piece fits every site.
- **Mirror images:** if some copies in a crystal are mirror images of the printed piece (a chiral conformation, or a metal ion with its bonds arranged one way or the other, as in MOF-74), the model shows them mirrored and the import note says so. The print list counts them on a line of their own; print those with the part mirrored in the slicer.
- **A link of several bonds** between two pieces (a K⁺ held by two oxygens of one cyclodextrin in CD-MOF-1) works the same way: the magnets meet halfway between the K⁺ and the middle of its two oxygens, with a rod from each oxygen to the magnet face.
- **Large cells:** CIFs that list the whole cell, or high-symmetry space groups, are fine (CD-MOF-1 has about 2,100 atoms per cell).
- **Several copies** of the same node or linker in the cell may differ (an optimised structure without symmetry, or floppy side chains). The most typical copy is printed. If the copies differ by more than 0.3 Å and the net is in the library, one printed piece can't sit exactly at every site, so the blocks are fitted to the ideal net instead: each molecule is turned to fit its site as closely as possible, and its magnet fittings (a rod and a flared socket) bend by up to 20° to meet the net's edges. The note after the import says which was used.
- **Stacked layers** or interpenetrated nets in one cell are the same framework, so one is modelled.
- **Scale:** 10 mm per Å to start with. A COF with large pores makes big pieces at that scale; the panel shows the node-to-node distance so you can pick a smaller one.
- **Not supported yet:** triazine COFs; phosphonate, sulfonate and catecholate MOFs.
- Use the **CIF**, not a MOL2 or PDB export of a supercell. Those files lose the bonds that cross the cell edges, so the framework falls apart.

## Any net from the RCSR

Step 3 lists the built-in nets. Below that, **Any net from the RCSR** adds any net from the [Reticular Chemistry Structure Resource](http://rcsr.net). Paste the **link** to a net's page (for example `http://rcsr.net/nets/pto` or `http://rcsr.net/layers/kgm`), or type its **name** (`pto`), and press **Add net**. A net's page shows one entry from RCSR's data file, so the app reads the net from that same file:

- **Desktop app (Mac or Windows):** it downloads RCSR's data file from rcsr.net the first time you add a net ([3dall.txt](http://rcsr.net/data/3dall.txt), about 3,750 3D nets, 4.5 MB; or [2dall.txt](http://rcsr.net/data/2dall.txt), about 250 layers) and keeps it in its data folder, so later nets load instantly, also offline.
- **Website:** a web page isn't allowed to read rcsr.net (it serves plain http and doesn't let other sites read it), so save the data file from rcsr.net and load it once with **⤓ Load RCSR data file…**. Your browser remembers it, so links and names work from then on.
- **Paste a page:** you can still copy a net's whole page (select all, copy) and paste that instead; it needs no data file.

The app expands the coordinates by the space group's symmetry, joins the vertices into edges and checks the result against RCSR's own coordination sequences. Each kind of vertex becomes a node card in step 4, as with the built-in nets. Added nets stay in the list (✕ removes one). The data file itself isn't kept, because it's large.

- **Coverage:** 96% of RCSR's 3D nets and 90% of its layers build and match RCSR exactly. About 60 nets have more than 400 vertices per cell, too many to model. The rest have printed coordinates that don't reproduce RCSR's own coordination sequences; for those the app says so instead of guessing.
- **Edge lengths:** most RCSR embeddings have equal edges. Where they don't, the net's row says how much they differ, and every magnet face still meets flush:
  - **With linkers:** the model gets one linker print per edge length (named with its length, e.g. `· 89.5 mm`). The shortest edge uses the linker as you designed it; longer edges get longer linkers. This also covers nets whose node types have different arm lengths.
  - **Node to node:** each node arm is lengthened to suit its own edge (the part is named `· arms fitted to the net`), and the assembly turns every node so each long arm lands on a long edge.
  - The print list counts each linker length separately, and the note under it gives the range of edge lengths.
- **Layers** given with b (or a) as the stacking axis are turned so the layer lies flat.
- **Data source:** nothing from RCSR is bundled with Reticublox. The desktop app downloads RCSR's data file from rcsr.net on your computer; on the website you load it yourself.
- **Space groups:** the symmetry operations for the settings RCSR uses (origin choice 2, hexagonal axes for R groups, and non-standard settings such as P2₁/n and I2/a) are in `js/spacegroups.js`, generated once with [gemmi](https://gemmi.readthedocs.io) from International Tables data.

## Simplify prints (fewer prints and magnets)
A big model needs many prints and magnets. **Simplify prints** (top of *Parts to print*, in both tabs) fuses blocks into bigger pieces. Where two blocks of one piece meet, the joint is solid plastic, with no magnets. Magnets are only needed where pieces meet.

| Choice | What is printed as one piece | Example: MOF-5, 3 × 3 × 3 cells |
|---|---|---|
| Separate blocks | every node and every linker | 81 prints, 270 magnets |
| Nodes with linkers attached | each node with linkers fixed to it; each linker goes with one of its two nodes, the same way round everywhere, so most pieces are alike | 27 prints, 162 magnets |
| One print per unit cell | all the blocks of a unit cell | |
| One print per 2 × 2 × 2 cells (2 × 2 for a layer) | bigger chunks, such as a whole cage | |
| Whole model as one print | the model on screen (each stacked layer is one piece); its open ends are sealed, so it needs no magnets | 1 print, 0 magnets |

- **Same pieces, counted once:** pieces that are turned or moved copies of each other are found automatically, using each block's own symmetry. The print list then says how many of each to print (*Print A ×8, Print B ×12…*). The 3D view shows each kind of piece in its own color.
- **Exact fit:** pieces are made from the exact parts, placed exactly as in the assembled model, so they fit together like the separate blocks did. Where two blocks are fused, they overlap by 0.6 mm so the plastic joins into one solid. A group whose blocks don't touch (some unit cells of a crystal) is printed as the pieces that are joined.
- **Magnet poles:** each magnet keeps the pole of the block it's on (node arms N-out, linker ends S-out; in a linker-free net, dark nodes N-out and light ones S-out). The print list gives the count of each pole for every piece.
- **Files:** each piece has STL and, for molecular models, multicolor 3MF downloads. **Download all** puts them in `fused/` with the assembly guide.
- **Big pieces:** large 3D pieces need supports (tree supports work well). A warning appears when a piece is longer than 250 mm, bigger than most print beds.
- **Single print (STL)**, next to *Download all*, saves the whole model on screen as one STL file: every block where it is in the assembled model, all joints solid, open ends sealed, and stacked layers joined through their posts. It's one solid piece with no magnets, for a display model. The menu beside it sets its size: **Small** (¼), **Medium** (½) or **Full** (the size of the magnet parts). The smoothness of the atoms and bonds is matched to the size, so smaller prints make smaller files. It works whatever Simplify prints is set to, and says the size, roughly how much PLA it needs and the file size. It warns when the model is over 250 mm, or when parts of it don't touch (so the file holds more than one piece).
- **What it changes:** the choice is saved with the model, in sessions and in build packages. Movies and ✎ Edit blocks still show the separate blocks.

## Magnets and polarity
- In the 3D view the inside of every magnet pocket is lime green (in the parts, the assembled model and the simple sketch), so it is easy to see where each magnet goes. The STL and 3MF files are not coloured by this.
- Each arm ends in a flared tip with a blind pocket for a disc magnet. The default is 6 × 3 mm with 0.15 mm clearance; you can change this under **Print settings**.
- **Node** magnets go in **N-out** and **linker** magnets go in **S-out**. Nodes then attract linkers and repel each other.
- In direct node–node mode, the nodes alternate between N-out and S-out. The bill of materials lists how many of each to make.
- The ZIP also holds a session file (`<model>.reticublox-session.json`) of the exact model on screen, crystal structure included. **Session ▾ → Open a session file…** (browser or desktop app) brings it back for reference while you build.
- Each STL filename includes its polarity, and the ZIP includes `ASSEMBLY_GUIDE.xlsx`, a spreadsheet (Excel, Numbers, Google Sheets, LibreOffice). **⤓ Spreadsheet** above the print list downloads it on its own:
  | Sheet | What's in it |
  |---|---|
  | Print list | every print and its file, magnets each (N-out and S-out), number to print, totals (as formulas), size, PLA, and ✓ columns to tick off printing and magnets |
  | Magnets | magnet and pocket size, magnets needed, and how to set the poles step by step |
  | Parts | each block design (kind, magnets, pole, arms, file), and the fused prints when Simplify prints is on |
  | Printing | how to lay out each kind of piece |
- **Copy** above the print list copies it tab-separated, so it pastes into a spreadsheet as columns.

## HKUST-1 (tbo)
1. Choose **MOF → 3D → tbo**. **Directly node–node** is selected automatically.
2. Set node T to **Molecule → Trimesic acid (BTC)** and node S to **Metal cluster → Cu₂/Zn₂ paddlewheel**, or leave both as Generic. Set both to **Print as → Molecular model** for an atom-and-bond model. Then press **Build model & parts**. BTC goes in N-out and the paddlewheel S-out.
3. One unit cell takes 32 BTC nodes, 24 paddlewheels and 192 magnets.

In tbo, the arms can't all be straight and equal while the paddlewheel is square *and* BTC is flat. The generated BTC block is therefore slightly pyramidal (117° between arms, each arm about 10° out of plane). It prints standing on its arm tips. In the real crystal, the bend is at the carboxylate instead.

## 3D COFs with tetrahedral nodes (dia, ctn, bor)
Use **Node – node (direct)**. The triangular node is N-out and the tetrahedral node is S-out.

| Net | Examples | Node geometry |
|---|---|---|
| dia | COF-300 (with a linker) | Ideal tetrahedron |
| ctn | COF-102, COF-103 | Nearly ideal: triangles flattened to exactly planar, tetrahedra within 2° |
| bor | COF-105, COF-108 | Tetrahedral node kept ideal (the same block as in dia), so the 3-c node is pyramidal (arms 19.5° out of plane) |

| pts | MOF-11, 3D porphyrin COFs | Comes in two variants; see below |
| stp | PCN-600 (Fe₃O trimer + TCPP) | Both exact: square, and a trigonal prism with arms 45° above and below the plane. This is the same prism as in acs, so one M₃O-trimer block works in both MIL-88 (acs) and PCN-600 (stp). |

**pts:** with straight equal edges, the square node and the tetrahedral node can't both be ideal.
- **pts — square kept ideal** (c/a = 2): the tetrahedral node becomes 90°/90°/120°. Use this with porphyrin or paddlewheel squares.
- **pts — tetrahedron kept ideal** (c/a = √2): the square becomes a 70.5° × 109.5° rectangle. Use this to reuse your dia/bor/ctn tetrahedral block.

In bor's cubic cell, straight sticks can't make the triangle flat *and* the tetrahedron ideal. If a molecule card's **Arm directions** is set to *From the 2D structure*, the card warns that a flat triangle doesn't fit. Keep it on *Match the net*.

The Assembly preview closes rings that cross the cell boundary and removes nodes that would hang by a single bond. The patch it shows, and its bill of materials, is therefore one connected model you can build.

By default the preview shows the **exact parts**: each copy is the real printed mesh (flares, facets, bulges, magnet pockets), turned onto its place in the net, so you see the finished model before printing. Switch to **Simple** for a quick ball-and-rod sketch.

**Perspective / Orthographic** (in the 3D view's toolbar) switches the camera. Perspective shows depth; orthographic keeps parallel lines parallel, so angles and lengths read true, which suits figures and checking a net's geometry. Switching keeps the view direction and size, and the choice is remembered. Saved images use the current camera.

**✎ Edit blocks** (in the Assembled model view) lets you change which blocks are in the model:

- **Remove:** click a node or a linker. A node takes its linkers with it.
- **Add:** faint blue spheres mark the open sites next to the model. Click one to add a node there; its complementary parts come with it automatically: the linkers to every neighbouring node already in the model (or, in a linker-free net, the direct bonds, with the node's magnets set to the opposite pole).
- **Put a linker back:** a removed linker leaves a faint rod; click it.
- **Undo** and **Reset** are on the bar at the bottom of the view; **Done** leaves edit mode.

The bill of materials and magnet count follow your edits, and the edits are kept when you change block shapes or colors. Changing the model size (cells) starts again from the full patch. Saved images leave out the blue markers.

**🎨 Style** (in the 3D view's toolbar) opens a panel you can keep open while you look at the model:

- **Colors:** five presets (Default, Vivid, Pastel, Earth, Greyscale), and a color picker for each block in view. When nodes bond directly, the N-out and S-out copies have separate colors. **Reset to preset** clears your own picks.
- **Finish:** Matte, Satin, Glossy or Metallic.
- **Block shapes** (Build from scratch): switch each generic node between Hub & arms and Sphere, and the linker between Ring bulges and Straight rod (with plain or flanged ends). The parts to print are rebuilt straight away, and the camera stays where it is. Molecule, SBU and CIF blocks keep their own shapes.

The colors and finish are remembered, and saved images use them.

**Save image** (top right of the 3D view) saves what you see, a block or the assembled model, as **PNG, TIFF, GIF or PDF** with a transparent background, cropped to the model. Choose 1×, 2× or 4× the on-screen size; 4× suits print figures. TIFF is tagged 300 dpi, and a PDF page is sized for 300 dpi. GIF transparency is on/off only, so edges are slightly jagged; use PNG or TIFF for slides and papers.

## Printing
- No block has a flat side. Planar blocks lie flat on their round underside; use a brim for adhesion.
- 3D blocks (tetrahedral, octahedral and others) print with one arm pointing straight up. Use tree supports.

## Code map
- `js/rcsr.js`: reads RCSR net pages and data files, expands them by symmetry, finds the edges and checks them against RCSR's coordination sequences
- `js/spacegroups.js`: symmetry operations for the space-group settings RCSR uses
- `js/nets.js`: net library, edge detection, coordination checks, patch generation and bipartite coloring
- `js/geometry.js`: solids using Manifold CSG (block rods, flares and bulges; molecular-model atoms, bonds and fittings; magnet pockets; print orientation) and the STL writer
- `js/chem.js`: RDKit.js parsing, ring and connection-group detection, molecule-to-block and molecule-to-model conversion, presets and SBUs
- `js/import3d.js`: 3D file import (MOL/SDF, MOL2, XYZ, PDB, CIF with symmetry expansion), bond and bond-order perception; whole-framework import (cut the linkages, group the monomers, match the net)
- `desktop/`: the Mac and Windows apps (Electron shell, icons, build scripts, `winres.py` for the Windows icon and name)
- `js/rot.js`: rotation helpers (matching a set of arm directions to a site in the net)
- `js/viewer.js`: three.js viewer for single blocks and the assembled patch
- `examples/`: demo build packages (`index.json` lists them for the Demo model menu)
- `js/threemf.js`: 3MF writer for multicolor prints (one multi-part object)
- `js/imageExport.js`: PNG, TIFF, GIF and PDF writers for **Save image** (transparent background)
- `js/main.js`: the four-step builder, parts list, assembly preview and export

To add a net, add an entry to `NETS` with its cell, vertex fractional coordinates and expected coordination numbers. At load time the app checks every vertex against those coordination numbers.

## Third-party libraries (in `vendor/`)
- three.js (MIT)
- manifold-3d (Apache-2.0)
- RDKit.js (BSD-3)
- JSME (BSD-3)
- JSZip (MIT)
