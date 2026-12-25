# MathPad • Train trip

Each 20-second MP4 includes original stereo music and sound effects. The story also works on mute. The matching JPEGs are cover frames. Use MathPad for widescreen playback and MathPad-vertical for mobile feeds.

## Suggested post

How far can a train go in two hours? What if you stay on for five?

Write the calculation in MathPad, click the answer to see the steps, then drag a number to see what changes. Free, open source, and usable offline.

## Editing

- `film.js` draws the train, landscape, animated notebook example and end card. The notebook is an illustrated close-up of the interaction. Times are in seconds.
- `score.mjs` synthesizes the soundtrack at 48 kHz. The main pulse is 120 BPM.
- `render.mjs` exports both layouts at 30 fps using Playwright Chromium and FFmpeg with libx264.

From the repository root, run `node assets/promo/render.mjs` to replace both videos and covers. Add `--proof` to render sample frames in /tmp instead. The renderer uses the project's cached Next.js development fonts. If those files are missing or their hashes have changed, set FRAUNCES and GEIST to absolute paths to the respective Latin variable WOFF2 files.
