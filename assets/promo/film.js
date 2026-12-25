// All positions are evaluated from the timeline so any frame can be rendered independently.
const canvas = document.querySelector("canvas"),
  c = canvas.getContext("2d")
const W = canvas.width,
  H = canvas.height,
  V = W < H,
  X = W / 2
const ink = "#192841",
  cream = "#faf7ef",
  yellow = "#ffdc54",
  blue = "#155994",
  violet = "#7044ba",
  grey = "#576578"
const clamp = (x) => Math.min(1, Math.max(x, 0))
let t
const ease = (a, d) => 1 - (1 - clamp((t - a) / d)) ** 4
function smooth(a, d) {
  const x = clamp((t - a) / d)
  return x * x * (3 - 2 * x)
}
function layer(x, y, s, alpha, fn) {
  if (alpha <= 0) return
  c.save()
  c.globalAlpha *= alpha
  c.translate(x, y)
  c.scale(s, s)
  fn()
  c.restore()
}
function box(x, y, w, h, r, color) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
function dot(x, y, r, color) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, 7)
  c.fill()
}
function line(points, color, width, fill = false) {
  c.beginPath()
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  c.lineWidth = width
  c.strokeStyle = c.fillStyle = color
  if (fill) c.fill()
  else c.stroke()
}
function font(size, display, weight) {
  c.font = (weight || (display ? 650 : 450)) + " " + size + "px " + (display ? "Fraunces" : "Geist")
  c.letterSpacing = -size * (display ? 0.033 : 0.025) + "px"
}
function text(str, x, y, size, color = ink, display = false, align = "left", weight) {
  font(size, display, weight)
  c.textAlign = align
  c.fillStyle = color
  c.fillText(str, x, y)
  return c.measureText(str).width
}
function mark(x, y, w, h, f) {
  const r = x + w * f
  line([x, y + 3, r, y - 4, r - 3, y + h, x + 2, y + h + 3], yellow, 1, true)
}
function title(str, y, size, a, highlight = false, color = ink) {
  font(size, true)
  const width = c.measureText(str).width
  if (highlight) mark(-width / 2 - 6, y - size * 0.29, width + 12, size * 0.38, ease(a + 0.28, 0.59))
  let x = -width / 2
  for (const [i, word] of str.split(" ").entries()) {
    const f = ease(a + i * 0.065, 0.51)
    layer(x, y + 60 * (1 - f), 1, f, () => text(word, 0, 0, size, color, true))
    x += c.measureText(word + " ").width
  }
}
function grid(x, y, w, h, step, color) {
  c.beginPath()
  for (let i = x; i < x + w; i += step) {
    c.moveTo(i, y)
    c.lineTo(i, y + h)
  }
  for (let j = y; j < y + h; j += step) {
    c.moveTo(x, j)
    c.lineTo(x + w, j)
  }
  c.strokeStyle = color
  c.lineWidth = 1.4
  c.stroke()
}
function logo(y, s, reverse = false) {
  layer(X, y, s, 1, () => {
    if (reverse) box(-249, -61, 122, 122, 29, cream)
    c.drawImage(document.images[0], -246, -58, 116, 116)
    text("MathPad", -107, 35, 94, reverse ? cream : ink, true, "left", 690)
  })
}
function pine(x, y, h, col) {
  line([x, y, x, y - h * 0.55], col, h * 0.048)
  for (let j = 0; j < 3; j++) {
    const w = h * (0.14 + 0.048 * j),
      b = y - h * (0.58 - j * 0.22)
    line([x - w, b, x, b - h * 0.42, x + w, b], col, 1, true)
  }
}
function scenery() {
  const intro = 1 - smooth(2.27, 0.72),
    out = smooth(13.6, 0.8)
  const lift = Math.max(intro, out)
  const rail = H - (V ? 200 : 42) - lift * (V ? 180 : 136)
  const travel = t * 215 + smooth(11.4, 2) * 420
  layer(0, rail, 1, 1, () => {
    const height = (V ? 390 : 265) * (0.52 + 0.48 * lift)
    dot(W * 0.765 - t * 3, -height * 1.07, Math.min(133, height * 0.46), yellow)
    for (let j = 0; j < 2; j++) {
      const p = [-10, 300]
      for (let x = -10; x <= W + 12; x += 6) {
        const u = x + travel * (0.09 + 0.12 * j)
        p.push(x, -height * (0.85 - 0.36 * j + 0.22 * Math.cos(u / 168 + j) + 0.11 * Math.sin(u / 92)))
      }
      line([...p, W + 10, 300], "#" + ["c3d9dc", "82aab6"][j], 1, true)
    }
    for (let i = 0; i < 28; i++) {
      const x = i * 96 - ((travel * 0.51) % 2688)
      pine(x + (x < -80 ? 2688 : 0), 4, (62 + 74 * (1 + Math.cos(i * 74))) * (0.55 + 0.45 * lift), "#38667b")
    }
    box(0, 0, W, 600, 0, "#29445c")
    box(0, 0, W, 9, 0, ink)
    for (let i = -travel % 48; i < W; i += 48) box(i, 10, 29, 9, 2, "#6b8796")
    const s = (V ? 1.05 : 1.35) * (0.72 + 0.28 * lift)
    const nose =
      W *
      (0.14 + 0.58 * ease(-0.3, 3.4) + 0.06 * Math.sin(t * 0.73) + 0.19 * smooth(11.4, 2) + 1.3 * smooth(14.35, 2.02))
    layer(nose, 0, s, 1, () => {
      for (let j = 0; j < 3; j++) {
        layer(-322 * j, 0, 1, 1, () => {
          box(-338, -36, 130, 14, 4, ink)
          for (const x of [-264, -218, -86, -44]) {
            dot(x, -17, 17, ink)
            dot(x, -17, 8, "#899bab")
            dot(x + 4 * Math.sin(travel / 17), -17 + 4 * Math.cos(travel / 17), 2, ink)
          }
          box(-316, -119, 313, 98, j ? 13 : [14, 83, 18, 14], ink)
          box(-312, -115, 305, 88, j ? 11 : [11, 78, 16, 11], yellow)
          box(-312, -54, 304, 11, 2, "#ee833a")
          box(-288, -105, 41, 77, 6, "#e8a02a")
          box(-282, -97, 29, 33, 4, ink)
          for (let k = 0; k < (j ? 5 : 4); k++) {
            const x = -231 + k * 44
            box(x, -97, 34, 34, 6, ink)
            line([x + 6, -70, x + 19, -91], "#395773", 5)
          }
          if (!j) {
            line([-54, -97, -38, -97, -14, -65, -54, -65], ink, 1, true)
            dot(-18, -48, 6, cream)
          }
        })
      }
    })
    for (let i = 0; i < 13; i++) {
      const x = i * 203 - ((travel * 1.6) % 2639)
      pine(x + (x < -100 ? 2639 : 0), V ? 480 : 250, (V ? 390 : 180) + Math.sin(i * 28) * 55, ink)
    }
  })
}
function pointer(x, y, at) {
  const p = smooth(at, 0.35)
  layer(x, y, 1 - 0.16 * Math.sin(p * Math.PI), 1, () => {
    layer(0, 0, 1, 1 - p, () => dot(0, 0, 45 * p, "#eeb32170"))
    const path = [0, 0, 5, 50, 17, 37, 29, 60, 39, 55, 27, 32, 46, 30, 0, 0]
    line(path, "white", 8)
    line(path, ink, 1, true)
  })
}
function demo() {
  const f = ease(2.42, 0.68),
    exit = smooth(13.62, 0.68),
    open = ease(7, 0.56)
  const n = 2 + [11.75, 12.25, 12.75].filter((a) => t >= a).length
  const zoom = (V ? 0.88 : 1.09) + 0.035 * smooth(3, 4)
  const height = 380 + open * 190
  layer(X, (V ? 910 : 510) + 540 * (1 - f) + exit * 950, zoom, f * (1 - exit), () => {
    const y = -height / 2
    for (const [a, b, label] of [
      [2.46, 6.24, "Write the math."],
      [6.32, 9.95, "Click the answer."],
      [10.04, 13.8, "Drag the time."],
    ]) {
      layer(0, y - (V ? 112 : 55) - 35 * smooth(b - 0.32, 0.32), 1, 1 - smooth(b - 0.32, 0.32), () =>
        title(label, 0, V ? 100 : 76, a),
      )
    }
    layer(0, y, 1, 1, () => {
      c.shadowColor = "#172a4240"
      c.shadowBlur = 54
      c.shadowOffsetY = 20
      box(-545, 0, 1090, height, 28, "#fffefa")
      c.shadowColor = "transparent"
      c.shadowOffsetY = 0
      c.shadowBlur = 0
      c.save()
      c.clip()
      grid(-545, 0, 1090, height, 38, "#35558010")
      c.restore()
      line([-484, 0, -484, height], "#f3c4b9", 2)
      text("#", -444, 75, 44, "#95a1ae")
      text("Train trip", -396, 76, 48, ink, true)
      const size = 52
      function row(parts, y, start, d) {
        const k = clamp((t - start) / d)
        let count = Math.floor(k * parts.map((p) => p[0]).join("").length),
          x = -444
        for (const [word, col] of parts) {
          x += text(word.slice(0, Math.max(0, count)), x, y, size, col)
          count -= word.length
        }
        if (k > 0 && k < 1) box(x + 3, y - 43, 4, 54, 2, ink)
        return x
      }
      row(
        [
          ["speed", violet],
          [" = ", grey],
          ["80", blue],
          [" km/h", grey],
        ],
        155,
        2.96,
        0.81,
      )
      font(size, false)
      const tx = -444 + c.measureText("time = ").width + 15
      const drag = smooth(10.83, 0.24) * (1 - smooth(13.13, 0.3))
      layer(tx, 214, 1, drag, () => {
        box(-23, -33, 46, 62, 9, "#ffe888")
        line([-16, 34, 16, 34], blue, 2.5)
      })
      row(
        [
          ["time", violet],
          [" = ", grey],
          [String(n), blue],
          [" h", grey],
        ],
        232,
        3.98,
        0.64,
      )
      const x = row(
        [
          ["distance", violet],
          [" = ", grey],
          ["speed", blue],
          [" · ", grey],
          ["time", blue],
          ["  =>", grey],
        ],
        318,
        4.83,
        1,
      )
      const a = ease(5.83, 0.28)
      layer(x + 125, 300, 0.88 + 0.12 * a - 0.06 * Math.sin(Math.PI * smooth(7, 0.25)), a, () => {
        box(-104, -43, 208, 82, 14, "#edca4b")
        box(-104, -45, 208, 79, 14, "#ffeb96")
        text(n * 80 + " km", 0, 16, 50, "#47350d", false, "center", 660)
      })
      layer(-413, 363, 1, open, () => {
        line([0, 0, 0, 166 * open], "#d7d1c5", 3)
        const rows = ["distance = speed × time", "= 80 km/h × " + n + " h", "= " + n * 80 + " km"]
        font(43, false)
        const dx = c.measureText("distance ").width
        rows.forEach((str, i) => {
          const p = ease(7.08 + i * 0.36, 0.38)
          layer(38 + (i ? dx : 0), 42 + i * 56 + 18 * (1 - p), 1, p, () =>
            text(str, 0, 0, 43, i === 2 ? ink : grey, false, "left", i === 2 ? 650 : 450),
          )
        })
      })
      const move = smooth(10.13, 0.93)
      layer(0, 0, 1, smooth(6.16, 0.32) * (1 - smooth(13.06, 0.33)), () => {
        const px = (x + 167 + 180 * (1 - ease(6.16, 0.85))) * (1 - move) + (tx + 5 + 144 * smooth(11.35, 1.6)) * move
        const py = (317 + 120 * (1 - ease(6.16, 0.85))) * (1 - move) + 231 * move - 54 * Math.sin(Math.PI * move)
        pointer(px, py, t < 10 ? 7 : 11.35)
      })
    })
  })
}
window.draw = (time) => {
  t = time
  c.lineCap = c.lineJoin = "round"
  box(0, 0, W, H, 0, cream)
  grid(-10, -10, W + 60, H + 60, 48, "#27467312")
  scenery()
  const intro = 1 - smooth(2.22, 0.42)
  if (intro) {
    layer(0, 0, 1, intro, () => logo(V ? 300 : 134, V ? 0.92 : 0.71))
    layer(X, (V ? 684 : 369) - 100 * (1 - intro), 1 + 0.025 * t, intro, () => {
      title("How far", 0, V ? 179 : 165, -0.18)
      title("in 2 hours?", V ? 175 : 157, V ? 166 : 162, 0.27, true)
    })
  }
  demo()
  const end = ease(15.55, 0.66)
  if (t > 13.88) {
    layer(X, V ? 676 : 329, 1, 1 - smooth(15.46, 0.36), () => {
      title("5 hours.", 0, 154, 13.9)
      title("400 km.", 163, 160, 14.12, true)
    })
  }
  if (end) {
    layer(0, H * (1 - end), 1, 1, () => {
      box(0, 0, W, H, 0, ink)
      grid(0, 0, W, H, 60, "#fffef70b")
      const p = ease(15.83, 0.62)
      logo(H * 0.5 - (V ? 196 : 137) + 80 * (1 - p), p * (V ? 1.69 : 2.12), true)
      layer(X, H * 0.5, 1, 1, () => {
        if (V) {
          title("Math that", 30, 111, 16.27, false, cream)
          title("shows its work.", 143, 111, 16.57, false, yellow)
        } else title("Math that shows its work.", 88, 96, 16.26, false, yellow)
        const q = ease(17.26, 0.52)
        layer(0, (V ? 300 : 216) + 22 * (1 - q), 1, q, () =>
          text("Free  ·  Open source  ·  Works offline", 0, 0, V ? 44 : 39, cream, false, "center", 460),
        )
      })
    })
  }
  return canvas.toDataURL("image/jpeg", 0.97).split(",")[1]
}
