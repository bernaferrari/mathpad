import { chromium } from "@playwright/test"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { score } from "./score.mjs"

process.chdir(fileURLToPath(new URL(".", import.meta.url)))
const preview = process.argv.includes("--proof")
// Next hashes the font files. Read the Latin face from the generated CSS
// so rebuilding the app or updating a font doesn't break the renderer.
function fontFile(family) {
  const override = process.env[family.toUpperCase()]
  if (override) return override
  for (const build of [".next/dev", ".next", ".next-e2e"]) {
    const dir = `../../${build}/static`
    if (!existsSync(`${dir}/chunks`)) continue
    for (const file of readdirSync(`${dir}/chunks`)) {
      if (!file.endsWith(".css")) continue
      const css = readFileSync(`${dir}/chunks/${file}`, "utf8")
      for (const [face] of css.matchAll(/@font-face\s*\{[^}]*\}/g)) {
        const name = face.match(/font-family:\s*["']?([^"';}]+)/)?.[1]
        if (name !== family || !/unicode-range:\s*U\+(?:\?\?|0+-0*FF)/i.test(face)) continue
        const filename = face.match(/media\/([\w.-]+\.woff2)/)?.[1]
        if (filename && existsSync(`${dir}/media/${filename}`)) return `${dir}/media/${filename}`
      }
    }
  }
  throw new Error(`Run pnpm build or set ${family.toUpperCase()} to the Latin ${family} WOFF2 file.`)
}

const fonts = ["Fraunces", "Geist"].map((name) => readFileSync(fontFile(name)).toString("base64"))
const icon = readFileSync("../../public/icons/icon.svg").toString("base64")
const audio = preview ? null : score()
const browser = await chromium.launch()
for (const vertical of [false, true]) {
  const name = vertical ? "MathPad-vertical" : "MathPad"
  const page = await browser.newPage()
  await page.setContent(
    `<canvas width="${vertical ? 1080 : 1920}" height="${vertical ? 1920 : 1080}"></canvas><img src="data:image/svg+xml;base64,${icon}">`,
  )
  await page.evaluate(async (fonts) => {
    for (const [i, data] of fonts.entries()) {
      const font = new FontFace(i ? "Geist" : "Fraunces", "url(data:font/woff2;base64," + data + ")", {
        weight: "100 900",
      })
      document.fonts.add(await font.load())
    }
    await document.images[0].decode()
  }, fonts)
  await page.addScriptTag({ path: "film.js" })
  const frame = async (t) => Buffer.from(await page.evaluate((t) => window.draw(t), t), "base64")
  if (preview) {
    for (const t of [2, 5.9, 9, 13.8, 15.4, 18]) writeFileSync("/tmp/" + name + t + ".jpg", await frame(t))
  } else {
    const enc = spawn(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        "30",
        "-i",
        "-",
        "-f",
        "f32le",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-i",
        "pipe:3",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "15",
        "-pix_fmt",
        "yuv420p",
        "-vf",
        "scale=out_color_matrix=bt709",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-c:a",
        "aac",
        "-b:a",
        "224k",
        "-movflags",
        "+faststart",
        name + ".mp4",
      ],
      { stdio: ["pipe", "ignore", "inherit", "pipe"] },
    )
    enc.stdio[3].end(audio)
    for (let i = 0; i < 600; i++) {
      const jpg = await frame(i / 30)
      if (i === 57) writeFileSync(name + ".jpg", jpg)
      if (!enc.stdin.write(jpg)) await once(enc.stdin, "drain")
    }
    enc.stdin.end()
    if ((await once(enc, "exit"))[0]) throw Error("encode failed")
  }
  await page.close()
}
await browser.close()
