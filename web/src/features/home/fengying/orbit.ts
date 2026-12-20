/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { Character } from './themes'

export function progressBetween(value: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

// 只在原有滚动帧里绘制。点位由序号确定，回滚会经过完全相同的星图。
export function orbitPainter(stage: HTMLElement, scene: Character) {
  const access = stage.parentElement?.querySelector<HTMLElement>('.fy-access')
  const canvas = access?.querySelector<HTMLCanvasElement>('.fy-orbit')
  const art = access?.querySelector<HTMLElement>('.fy-lights')
  const avatar = stage.querySelector<HTMLElement>(
    '[aria-pressed="true"] .fy-portrait'
  )
  if (!canvas || !art || !avatar || !access || !canvas.clientWidth) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const accent = scene.accent
  function glow(x: number, y: number, size: number, alpha: number) {
    if (!ctx || alpha <= 0) return
    ctx.globalAlpha = alpha
    const halo = ctx.createRadialGradient(x, y, 0, x, y, size)
    halo.addColorStop(0, '#fff')
    halo.addColorStop(0.13, accent)
    halo.addColorStop(1, `${accent}00`)
    ctx.fillStyle = halo
    ctx.fillRect(x - size, y - size, size * 2, size * 2)
  }

  return (p: number, still: boolean) => {
    const bounds = canvas.getBoundingClientRect()
    const image = art.getBoundingClientRect()
    const origin = avatar.getBoundingClientRect()
    const { width: w, height: h } = bounds
    if (!w || !h) return
    const dpr = Math.min(window.devicePixelRatio, 1.5, 1920 / w, 1620 / h)
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      ctx.setTransform(width / w, 0, 0, height / h, 0, 0)
    }
    ctx.clearRect(0, 0, w, h)
    const top = h - access.clientHeight
    const startX = origin.left - bounds.left + origin.width / 2
    const startY = origin.bottom - bounds.top + 4
    const cx = image.left - bounds.left + image.width / 2
    const cy = image.top - bounds.top + image.height / 2
    const rx = art.offsetWidth / 2
    const mobile = cx < w * 0.59
    const reveal = still ? 1 : progressBetween(p, 0.06, 0.75)

    // 头像的尾光先沿两幕交界向左收笔。窄屏沿左侧绕开按钮。
    const x = w * 0.035,
      y = top + (h - top) * (mobile ? 0.4 : 0.26)
    const bend = top - 5
    const trail = ctx.createLinearGradient(startX, startY, x, y)
    trail.addColorStop(0, `${accent}44`)
    trail.addColorStop(0.26, '#fff')
    trail.addColorStop(0.66, accent)
    trail.addColorStop(1, `${accent}00`)
    ctx.beginPath()
    ctx.moveTo(startX, startY)
    ctx.bezierCurveTo(startX, bend, -w * 0.04, bend, x, y)
    ctx.strokeStyle = trail
    ctx.globalAlpha = still ? 0.52 : 1 - progressBetween(p, 0.62, 0.96)
    ctx.shadowBlur = 8
    ctx.shadowColor = accent
    ctx.lineWidth = 1.45
    ctx.stroke()
    ctx.shadowBlur = 0
    if (!still) {
      const t = progressBetween(p, 0, 0.5),
        u = 1 - t
      glow(
        (u * u * u + 3 * u * u * t) * startX -
          3 * u * t * t * w * 0.04 +
          t * t * t * x,
        u * u * u * startY + 3 * u * t * bend + t * t * t * y,
        12,
        0.9 * (1 - t)
      )
    }
    if (!reveal) return

    // 远星先亮，近星最后成图。给接入文字、主体和下方地景留出空间。
    ctx.fillStyle = '#fff'
    for (let i = 1; i <= 86; i++) {
      const depth = ((i * 37) % 83) / 83
      const px = ((i * 0.61803398875) % 1) * w
      const py =
        top +
        (h - top) * (((i * i * 19) % 173) / 230 + 0.022) +
        (1 - reveal) * depth * 26
      const row = (py - top) / (h - top)
      if (
        (mobile ? row > 0.45 : px < w * 0.53 && row > 0.19) ||
        Math.hypot(px - cx, py - cy) < rx * 0.6
      ) {
        continue
      }
      const alpha = progressBetween(reveal, depth * 0.62, depth * 0.62 + 0.37)
      if (!alpha) continue
      ctx.globalAlpha = alpha * (0.32 + depth * 0.64)
      ctx.beginPath()
      ctx.arc(px, py, 0.48 + depth * 1.02, 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-0.28)
    // 同一椭圆上用前后两段不同强度的弧光，从物件边缘让出中间主体。
    const angle = still ? 0 : reveal * Math.PI * 0.92
    ctx.lineWidth = 1.15
    ctx.strokeStyle = accent
    for (const offset of [0, Math.PI]) {
      const a = angle + offset
      ctx.globalAlpha = reveal * (offset ? 0.32 : 0.74)
      ctx.beginPath()
      ctx.ellipse(0, 0, rx, rx * 0.34, 0, a - 0.94 * reveal, a)
      ctx.stroke()
      glow(rx * Math.cos(a), rx * 0.34 * Math.sin(a), 9, reveal * 0.94)
    }
    ctx.restore()
    const nodes = progressBetween(reveal, 0.18, 0.96)
    for (const side of [-1, 1]) {
      ctx.strokeStyle = accent
      ctx.lineWidth = 0.8
      ctx.beginPath()
      const points = [
        [0.68, -0.69],
        [0.98, -0.83],
        [1.09, -0.57],
        [0.95, -0.41],
      ]
      points.forEach(([dx, dy], i) => {
        const px = cx + side * dx * rx
        const py = cy + (dy + (side < 0 ? 0.13 : 0)) * rx - (1 - nodes) * 15
        ctx.lineTo(px, py)
        glow(px, py, i === 1 ? 8 : 4, nodes)
      })
      ctx.globalAlpha = nodes * 0.48
      ctx.stroke()
    }
  }
}
