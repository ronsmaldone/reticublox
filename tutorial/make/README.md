# Remaking the tutorial screenshots and video

These scripts regenerate `tutorial/img/` and `tutorial/reticublox-tutorial.mp4` after the app changes. They need macOS (Google Chrome, the `say` voice and Xcode's `swiftc`); no Python packages.

1. Serve the app: `python3 serve.py` (port 8765).
2. Screenshots: `python3 capture.py` drives a headless Chrome through the scenes in `scenes.py` and saves them in `shots/` (2880 × 1620). `python3 capture.py 14-step4` retakes one scene.
3. Narration: `python3 narrate.py` speaks each scene's text with the Samantha voice into `audio/`, times the scenes and writes `manifest.json` and `captions.vtt`.
4. Video: `swiftc -O -o video video.swift && ./video manifest.json out/reticublox-tutorial.mp4` (1920 × 1080 H.264 with AAC narration).
5. Copy into the tutorial: the video and `captions.vtt` to `tutorial/`, and the screenshots as 1600-px JPEGs to `tutorial/img/` (for example `sips -Z 1600 -s format jpeg shots/04-mof5.png --out ../img/04-mof5.jpg`).

`scenes.py` holds each scene's caption, narration and the steps that set up the app; `helpers.js` has the clicking and highlighting helpers.
