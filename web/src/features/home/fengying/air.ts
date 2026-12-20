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

// 单位为 CSS 像素。不同景深的物体共享同一阵风，近景运动更快。
const maple =
  'M0 -15 3 -7 6 -10 5 -2 12 -6 10 0 14 1 4 7 6 10 1 9 0 15 -1 9 -7 10 -5 7 -14 1 -10 0 -12 -6 -5 -2 -6 -10 -3 -7Z'
const feather = 'M-12 10Q-6 -9 14 -12Q10 -4 4 -1L9 -2Q2 6 -6 7L-1 5Q-6 9 -12 10'
const star = 'M0 -13Q1 0 11 0Q1 1 0 13Q-1 1 -11 0Q-1 0 0 -13'
const flake =
  'M-1 -11H1V-2L10 -7L11 -5L2 0L11 5L10 7L1 2V11H-1V2L-10 7L-11 5L-2 0L-11 -5L-10 -7L-1 -2Z'
const ginkgo =
  'M0 5Q-8 3 -13 -4Q-14 -11 -2 -12L0 -5L2 -12Q14 -11 13 -4Q8 3 1 5L2 14H0Z'
const paper = 'M-9 -10Q-2 -13 8 -9L11 8Q3 12 -8 8Z'
const shapes = {
  claude: maple,
  deepseek: '',
  chatgpt: feather,
  gemini: star,
  glm: flake,
  qwen: ginkgo,
  grok: maple,
}

export function animateAir(canvas: HTMLCanvasElement, scene: Character) {
  const context = canvas.getContext('2d')
  if (!context) return
  const ctx = context
  const stamp = new Path2D(shapes[scene.id])
  const page = new Path2D(paper)
  const rising = scene.id === 'deepseek'
  const comet = scene.id === 'gemini'
  const fall = comet ? 53 : 29
  let width = 0
  let height = 0
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const scale = Math.min(devicePixelRatio, 1.5, 1800 / width)
    canvas.width = width * scale
    canvas.height = height * scale
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
  })
  resize.observe(canvas)
  const particles = Array.from({ length: 46 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    depth: 0.25 + Math.random() ** 2,
    phase: i * 2.4,
  }))
  let last = 0
  let frame = 0
  function render(now: number) {
    frame = requestAnimationFrame(render)
    if (!width || !height || now - last < 32) return
    last = now
    const t = now / 1000
    ctx.clearRect(0, 0, width, height)
    particles.forEach(({ x, y, phase, depth }, i) => {
      const wind = t * depth
      const dx = wind * (comet ? 74 : 16) + Math.sin(t * 0.58 + phase) * 32
      const dy = wind * (rising ? -40 : fall) + Math.sin(t * 0.9 + phase) * 11
      const u =
        ((((x * (width + 80) + dx) % (width + 80)) + width + 80) %
          (width + 80)) -
        40
      const v =
        ((((y * (height + 80) + dy) % (height + 80)) + height + 80) %
          (height + 80)) -
        40
      const light = 0.68 + 0.27 * Math.sin(phase + t * 1.55)
      ctx.save()
      ctx.translate(u, v)
      ctx.globalAlpha = light
      ctx.fillStyle = i % 3 === 0 ? '#fff3d9' : scene.accent
      if (i < 34) {
        ctx.beginPath()
        ctx.arc(0, 0, depth * 1.8, 0, Math.PI * 2)
        ctx.fill()
      } else if (rising) {
        ctx.strokeStyle = '#aff4ff'
        ctx.beginPath()
        ctx.arc(0, 0, depth * 7, 0, Math.PI * 2)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(-depth * 3, -depth * 3, depth * 1.4, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.rotate(phase + t * (comet ? 0.34 : 0.75))
        ctx.scale((comet ? 1 : Math.cos(t + phase)) * depth, depth)
        ctx.fill(scene.id === 'claude' && i % 3 === 0 ? page : stamp)
      }
      ctx.restore()
    })
  }
  frame = requestAnimationFrame(render)
  return () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
  }
}
