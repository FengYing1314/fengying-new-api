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
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { StrictMode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/stores/auth-store'

import {
  guideLinks,
  isFengyingHost,
  openingModel,
  preloadHomePortrait,
} from '../opening'
import { ModelStage } from '../stage'

const locale = createInstance()
await locale
  .use(initReactI18next)
  .init({ lng: 'en', resources: { en: { translation: {} } } })

function enableMotion() {
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
  vi.spyOn(window, 'matchMedia').mockReturnValue(motion)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
}

function HomeSections() {
  return (
    <StrictMode>
      <ModelStage />
    </StrictMode>
  )
}

async function openStage(expected = 'Claude', sections = false) {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const router = createRouter({
    routeTree: createRootRoute({
      component: sections ? HomeSections : ModelStage,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <I18nextProvider i18n={locale}>
      <RouterProvider router={router} />
    </I18nextProvider>
  )
  await screen.findByRole('heading', { name: expected, level: 1 })
  return userEvent.setup()
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  sessionStorage.removeItem('fengying.home.lastCharacter')
  vi.unstubAllGlobals()
})

// jsdom 没有网络图片解码，按用户选中的原画触发实际加载事件。
function picture(name: string) {
  const image = [...screen.getByRole('main').querySelectorAll('img')].find(
    (img) => img.src.endsWith(`/${name.toLowerCase()}.webp`)
  )
  if (!image) throw new Error(`Missing artwork: ${name}`)
  return image
}

// React 在缺少 AnimationEvent 的 jsdom 中可能监听带前缀的事件。
function finishAnimation(element: Element) {
  fireEvent.animationEnd(element)
  if (element.isConnected) {
    fireEvent(element, new Event('webkitAnimationEnd', { bubbles: true }))
  }
}

function load(name: string) {
  fireEvent.load(picture(name))
}

it('switches between all seven models without leaving the page or losing the API links', async () => {
  const user = await openStage()
  for (const name of [
    'DeepSeek',
    'ChatGPT',
    'Gemini',
    'GLM',
    'Qwen',
    'Grok',
    'Claude',
  ]) {
    await user.click(screen.getByRole('button', { name }))
    load(name)
    expect(screen.getByRole('heading', { name, level: 1 })).toBeVisible()
    expect(screen.getByRole('button', { name })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  }
  expect(
    screen.getByRole('link', { name: 'View models and pricing' })
  ).toHaveAttribute('href', '/pricing')
  expect(
    screen.getByRole('link', { name: 'Integration guide' })
  ).toHaveAttribute('href', '/about')
  expect(screen.getByRole('main')).not.toHaveTextContent(
    'https://api.fengying.xin/v1'
  )
})
it('wraps, pauses playback and exits the wallpaper with Escape', async () => {
  enableMotion()
  const user = await openStage()
  await user.click(screen.getByRole('button', { name: 'Pause animation' }))
  await user.click(screen.getByRole('button', { name: 'Previous model' }))
  load('Grok')
  expect(screen.getByRole('heading', { name: 'Grok' })).toBeVisible()
  expect(
    screen.getByRole('main').querySelector('.fy-playback')
  ).toHaveTextContent('0707')
  await user.click(screen.getByRole('button', { name: 'Next model' }))
  load('Claude')
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Play animation' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  expect(
    screen.getByRole('button', { name: 'Exit wallpaper mode' })
  ).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.getByRole('button', { name: 'Wallpaper mode' })).toBeVisible()
})
it('recognizes a horizontal swipe and leaves vertical scrolling alone', async () => {
  await openStage()
  const main = screen.getByRole('main')
  fireEvent.touchStart(main, { touches: [{ clientX: 260, clientY: 200 }] })
  fireEvent.touchEnd(main, { changedTouches: [{ clientX: 180, clientY: 30 }] })
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  fireEvent.touchStart(main, { touches: [{ clientX: 280, clientY: 240 }] })
  fireEvent.touchEnd(main, { changedTouches: [{ clientX: 70, clientY: 218 }] })
  load('DeepSeek')
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
})

it('keeps manual selection and access links available with reduced motion and missing artwork', async () => {
  const user = await openStage()
  expect(screen.queryByRole('button', { name: 'Pause animation' })).toBeNull()
  const primary = screen.getByRole('main').querySelector('img')
  if (!primary) throw new Error('No model portrait')
  const initial = primary.src
  fireEvent.error(primary)
  const fallback = screen
    .getByRole('main')
    .querySelector<HTMLImageElement>('.fy-preview')
  if (!fallback) throw new Error('Missing thumbnail')
  expect(fallback.src).not.toBe(initial)
  fireEvent.load(fallback)
  await user.click(screen.getByRole('button', { name: 'GLM' }))
  load('GLM')
  expect(screen.getByRole('heading', { name: 'GLM' })).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'View models and pricing' })
  ).toHaveAttribute('href', '/pricing')
})
it('supports keyboard selection before a visitor has focused a control', async () => {
  await openStage()
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  load('DeepSeek')
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
  load('Claude')
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
})

it('keeps the original portrait unobstructed when paused during entry or switching models', async () => {
  enableMotion()
  const user = await openStage()
  const main = screen.getByRole('main')
  const original = main.querySelector('img')
  if (!original) throw new Error('No portrait')
  fireEvent.load(original)
  await user.click(screen.getByRole('button', { name: 'Pause animation' }))
  for (const name of [
    'Claude',
    'DeepSeek',
    'ChatGPT',
    'Gemini',
    'GLM',
    'Qwen',
    'Grok',
  ]) {
    await user.click(screen.getByRole('button', { name }))
    const portrait = picture(name)
    if (!portrait) throw new Error('No portrait')
    fireEvent.load(portrait)
    const source = portrait.src
    expect(source).toContain(name.toLowerCase())
    expect(
      [...main.querySelectorAll('img')].filter((img) => img.src === source)
    ).toHaveLength(1)
  }
  await user.click(screen.getByRole('button', { name: 'Play animation' }))
  const resumed = main.querySelector('img')
  expect(resumed).toBeVisible()
  expect(
    [...main.querySelectorAll('img')].filter((img) => img.src === resumed?.src)
  ).toHaveLength(1)
})

// jsdom 不播放 CSS 动画，单独核验实际样式表中线稿的播放与窄屏布局规则。
const sheet = new CSSStyleSheet()
sheet.replaceSync(
  readFileSync(join(import.meta.dirname, '../home.css'), 'utf8')
)
function mediaStyles(condition: string) {
  return [...sheet.cssRules].flatMap((rule) =>
    rule instanceof CSSMediaRule && rule.conditionText.includes(condition)
      ? [...rule.cssRules].filter((style) => style instanceof CSSStyleRule)
      : []
  )
}
it('runs the diagonal drawing and title fill together when motion is enabled', () => {
  const rules = mediaStyles('prefers-reduced-motion: no-preference')
  const drawing = rules.find((rule) =>
    rule.selectorText.split(',')[0].endsWith('.fy-etch')
  )
  const fill = rules.find((rule) =>
    rule.selectorText.endsWith('.fy-title-fill')
  )
  expect(drawing?.style.animation).toContain('fy-draw')
  expect(drawing?.style.animation).toContain(
    'var(--fy-color-time) var(--fy-reveal-delay)'
  )
  expect(fill?.style.animation).toContain(
    'var(--fy-color-time) var(--fy-reveal-delay)'
  )
  const arc = rules.find((rule) => rule.selectorText.endsWith('.fy-arc-sweep'))
  expect(arc?.style.animation).toContain('var(--fy-reveal-delay)')
})

it('keeps narrow screens on equal targets with the current name outside the avatar row', async () => {
  const user = await openStage()
  await user.click(screen.getByRole('button', { name: 'DeepSeek' }))
  load('DeepSeek')
  const group = screen.getByRole('group', { name: 'Models' })
  expect(group.querySelectorAll('button')).toHaveLength(9)
  expect(group.querySelector('.fy-current')).toHaveTextContent('DeepSeek')
  const compact = mediaStyles('max-width: 820px')
  expect(
    compact.find((rule) => rule.selectorText === '.fy-cast')?.style
      .gridTemplateColumns
  ).toBe('repeat(9, minmax(0, 1fr))')
  const phone = mediaStyles('max-width: 420px')
  expect(
    phone.find((rule) => rule.selectorText === '.fy-cast')?.style
      .gridTemplateColumns
  ).toBe('repeat(7, minmax(0, 1fr))')
  expect(
    phone.find((rule) => rule.selectorText === '.fy-cast .fy-arrow')?.style
      .gridRow
  ).toBe('2')
  expect(
    compact.find((rule) => rule.selectorText === '.fy-current')?.style.position
  ).toBe('absolute')
})

it('draws each decoded model full-frame and does not replay a repeated selection', async () => {
  enableMotion()
  const user = await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  expect(main).toHaveAttribute('data-intro-mode', 'initial')
  const heading = screen.getByRole('heading', { name: 'Claude' })
  const arc = heading.querySelector('.fy-arc-sweep')
  if (!arc) throw new Error('Missing title sweep')
  finishAnimation(arc)
  expect(main).toHaveAttribute('data-intro-mode', 'initial')
  const drawing = main.querySelector('.fy-etch')
  expect(drawing).toBeInTheDocument()
  expect(drawing?.closest('.fy-effects')).toBeNull()
  expect(main.querySelector('.fy-ink')?.closest('.fy-camera')).toBe(
    drawing?.closest('.fy-camera')
  )
  if (!drawing) throw new Error('Missing opening drawing')
  for (const type of ['animationend', 'webkitAnimationEnd']) {
    fireEvent(
      drawing,
      Object.assign(new Event(type, { bubbles: true }), {
        pseudoElement: '::after',
      })
    )
  }
  expect(drawing).toBeInTheDocument()
  finishAnimation(drawing)
  expect(main.querySelector('.fy-etch')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Next model' }))
  expect(main.querySelector('.fy-etch')).toBeNull()
  load('DeepSeek')
  expect(arc).not.toBeInTheDocument()
  expect(main.querySelectorAll('.fy-arc')).toHaveLength(1)
  const old = picture('Claude').closest('.fy-scene')
  if (!old) throw new Error('Missing previous frame')
  finishAnimation(old)
  expect(old).not.toBeInTheDocument()
  expect(main).toHaveAttribute('data-intro-mode', 'switch')
  const next = main.querySelector('.fy-etch')
  if (!next) throw new Error('Missing switch drawing')
  expect(next.querySelector('img')?.src).toBe(picture('DeepSeek').src)
  expect(main.querySelector('.fy-effects')).toBeNull()
  finishAnimation(next)
  expect(main.querySelector('.fy-effects')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'DeepSeek' }))
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it('retains the active artwork and selection until decode and ignores superseded requests', async () => {
  const user = await openStage()
  load('Claude')
  const next = screen.getByRole('button', { name: 'Next model' })
  await user.click(next)
  const slow = picture('DeepSeek')
  let resolve!: () => void
  const decoded = new Promise<void>((done) => {
    resolve = done
  })
  slow.decode = () => decoded
  fireEvent.load(slow)
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Claude' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(picture('Claude')).toBeInTheDocument()
  await user.click(next)
  load('ChatGPT')
  await act(async () => resolve())
  expect(screen.getByRole('heading', { name: 'ChatGPT' })).toBeVisible()
  expect(screen.getByRole('main').querySelector('.fy-maker')).toHaveTextContent(
    'OpenAI'
  )
  await user.click(next)
  fireEvent.error(picture('Gemini'))
  expect(screen.getByRole('heading', { name: 'ChatGPT' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Gemini' }))
  load('Gemini')
  expect(screen.getByRole('heading', { name: 'Gemini' })).toBeVisible()
})

it('avoids the last shown model on a new visit even with the same random sample', async () => {
  const user = await openStage()
  load('Claude')
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  cleanup()
  await openStage('DeepSeek')
  expect(screen.getByRole('button', { name: 'DeepSeek' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

it('suspends automatic changes below the hero and restores the same model on return', async () => {
  enableMotion()
  await openStage()
  load('Claude')
  const main = screen.getByRole('main')
  const rect = vi.spyOn(main, 'getBoundingClientRect')
  rect.mockReturnValue(new DOMRect(0, -700, 1200, 800))
  fireEvent.scroll(window)
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'false'))
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  expect(main.querySelector('img[src$="/deepseek.webp"]')).toBeNull()
  rect.mockReturnValue(new DOMRect(0, 0, 1200, 800))
  fireEvent.scroll(window)
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'true'))
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it.each([
  [900, 510],
  [1280, 750],
  [2482, 1281],
])(
  'keeps manual controls available in the access area at %i × %i',
  async (width, height) => {
    enableMotion()
    vi.stubGlobal('innerHeight', height)
    const user = await openStage()
    load('Claude')
    const main = screen.getByRole('main')
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, -397, width, height)
    )
    fireEvent.scroll(window)
    await waitFor(() => expect(main).toHaveAttribute('data-playing', 'false'))
    const next = screen.getByRole('button', { name: 'Next model' })
    await user.click(next)
    load('DeepSeek')
    expect(main.querySelector('.fy-etch img')).toHaveAttribute(
      'src',
      expect.stringContaining('deepseek.webp')
    )
    fireEvent.keyDown(next, { key: 'ArrowRight' })
    load('ChatGPT')
    expect(main.querySelector('.fy-etch img')).toHaveAttribute(
      'src',
      expect.stringContaining('chatgpt.webp')
    )
    fireEvent.touchStart(main, { touches: [{ clientX: 70, clientY: 180 }] })
    fireEvent.touchEnd(main, {
      changedTouches: [{ clientX: 220, clientY: 178 }],
    })
    load('DeepSeek')
    expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
    expect(main).toHaveAttribute('data-playing', 'false')
    expect(main.querySelector('.fy-etch img')).toHaveAttribute(
      'src',
      expect.stringContaining('deepseek.webp')
    )
  }
)

it('cancels a pending automatic change in the background and starts a new cycle on selection', async () => {
  enableMotion()
  const user = await openStage()
  load('Claude')
  const main = screen.getByRole('main')
  const progress = main.querySelector('.fy-track i')
  if (!progress) throw new Error('Missing progress')
  finishAnimation(progress)
  expect(picture('DeepSeek')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  expect(main).toHaveAttribute('data-playing', 'false')
  expect(main.querySelector('img[src$="/deepseek.webp"]')).toBeNull()
  hidden.mockReturnValue(false)
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'true'))
  expect(main.querySelector('.fy-etch')).toBeNull()
  const resumed = main.querySelector('.fy-track i')
  await user.click(screen.getByRole('button', { name: 'Gemini' }))
  expect(main.querySelector('.fy-track i')).not.toBe(resumed)
  load('Gemini')
  expect(screen.getByRole('heading', { name: 'Gemini' })).toBeVisible()
})

it('keeps a usable frame on decode failure and retries the same selection', async () => {
  const user = await openStage()
  load('Claude')
  const next = screen.getByRole('button', { name: 'Next model' })
  await user.click(next)
  const broken = picture('DeepSeek')
  broken.decode = vi.fn().mockRejectedValue(new Error('decode'))
  fireEvent.load(broken)
  await waitFor(() => expect(broken).not.toBeInTheDocument())
  expect(picture('Claude')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  await user.click(next)
  load('DeepSeek')
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
})

it('waits for the first image even when reselected during a fast reverse', async () => {
  enableMotion()
  const user = await openStage()
  await user.click(screen.getByRole('button', { name: 'Next model' }))
  load('DeepSeek')
  await user.click(screen.getByRole('button', { name: 'Previous model' }))
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
  load('Claude')
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  expect(
    screen.getByRole('main').querySelector('.fy-etch img')
  ).toHaveAttribute('src', expect.stringContaining('claude.webp'))
})

it('bounds initial image and thumbnail stalls without blocking access or retries', async () => {
  enableMotion()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const user = await openStage()
  try {
    const first = picture('Claude')
    act(() => vi.advanceTimersByTime(6000))
    expect(first).toBeInTheDocument()
    expect(
      screen.getByRole('main').querySelector('.fy-preview')
    ).toHaveAttribute('src', expect.stringContaining('claude-thumb'))
    act(() => vi.advanceTimersByTime(3000))
  } finally {
    vi.useRealTimers()
  }
  expect(picture('DeepSeek')).toBeInTheDocument()
  fireEvent.error(picture('DeepSeek'))
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-scene[data-ready="false"]')).toBeNull()
  expect(
    screen.getByRole('link', { name: 'View models and pricing' })
  ).toHaveAttribute('href', '/pricing')
  await user.click(screen.getByRole('button', { name: 'Claude' }))
  load('Claude')
  expect(picture('Claude').closest('.fy-scene')).toHaveAttribute(
    'data-ready',
    'true'
  )
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it('tries the next image on double failure without loading the whole cast', async () => {
  await openStage()
  const main = screen.getByRole('main')
  fireEvent.error(picture('Claude'))
  const thumb = main.querySelector('.fy-preview')
  if (!thumb) throw new Error('Missing thumbnail')
  fireEvent.error(thumb)
  expect(main.querySelectorAll('.fy-ink')).toHaveLength(1)
  load('DeepSeek')
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
})

it('keeps the single recovery request across a hidden tab without replaying on return', async () => {
  enableMotion()
  await openStage()
  const main = screen.getByRole('main')
  fireEvent.error(picture('Claude'))
  const preview = main.querySelector('.fy-preview')
  if (!preview) throw new Error('Missing fallback')
  fireEvent.error(preview)
  const recovery = picture('DeepSeek')
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  hidden.mockReturnValue(false)
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'true'))
  expect(main.querySelectorAll('.fy-ink')).toHaveLength(1)
  expect(recovery).toBeInTheDocument()
  fireEvent.load(recovery)
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeVisible()
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it('skips a failed automatic image and thumbnail and draws the next successful model', async () => {
  enableMotion()
  await openStage()
  load('Claude')
  const main = screen.getByRole('main')
  function advance() {
    const progress = main.querySelector('.fy-track i')
    if (!progress) throw new Error('Missing playback progress')
    finishAnimation(progress)
  }
  advance()
  fireEvent.error(picture('DeepSeek'))
  const thumb = main.querySelector('.fy-scene[data-pending="true"] .fy-preview')
  if (!thumb) throw new Error('Missing automatic fallback')
  fireEvent.error(thumb)
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  load('ChatGPT')
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('chatgpt.webp')
  )
})

it('draws a wallpaper selection and clears it when paused without replay on resume', async () => {
  enableMotion()
  const user = await openStage()
  load('Claude')
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  await user.keyboard('{ArrowRight}')
  load('DeepSeek')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('deepseek.webp')
  )
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Pause animation' }))
  await user.click(screen.getByRole('button', { name: 'Play animation' }))
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it('reuses the decoded frame when reversing before the previous artwork has faded', async () => {
  enableMotion()
  const user = await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  await user.click(screen.getByRole('button', { name: 'Next model' }))
  load('DeepSeek')
  expect(picture('Claude').closest('.fy-scene')).toHaveAttribute(
    'data-outgoing',
    'true'
  )
  await user.click(screen.getByRole('button', { name: 'Previous model' }))
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('claude.webp')
  )
  expect(main).toHaveAttribute('data-loading', 'false')
})

it('keeps a decoded opening intact until the requested image is ready', async () => {
  enableMotion()
  const user = await openStage()
  load('Claude')
  await user.click(screen.getByRole('button', { name: 'Qwen' }))
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('claude.webp')
  )
  load('Qwen')
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('qwen.webp')
  )
})

it.each([
  { name: 'DeepSeek', draw: 0.2, left: 712, top: 62, width: 784 },
  { name: 'ChatGPT', draw: 0.35, left: 674, top: 0, width: 896 },
  { name: 'GLM', draw: 0.65, left: 758, top: 59, width: 784 },
  { name: 'Grok', draw: 0.95, left: 630, top: 1, width: 896 },
])('places the wider $name preview in its original crop', async (crop) => {
  vi.spyOn(Math, 'random').mockReturnValue(crop.draw)
  preloadHomePortrait()
  await openStage(crop.name)
  const original = picture(crop.name)
  fireEvent.error(original)
  const preview =
    original.parentElement?.querySelector<HTMLImageElement>('.fy-preview')
  if (!preview) throw new Error('Missing temporary portrait')
  const pixels = (percent: string, size: number) =>
    (Number.parseFloat(percent) * size) / 100
  expect(pixels(preview.style.left, 1672)).toBeCloseTo(crop.left)
  expect(pixels(preview.style.top, 941)).toBeCloseTo(crop.top)
  expect(pixels(preview.style.width, 1672)).toBeCloseTo(crop.width)
})

it.each(['load', 'decode'])(
  'keeps a slow %s alive and upgrades the temporary portrait without replaying the opening',
  async (delay) => {
    enableMotion()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await openStage()
    const original = picture('Claude')
    let resolve!: () => void
    if (delay === 'decode') {
      const decoded = new Promise<void>((done) => {
        resolve = done
      })
      original.decode = () => decoded
      fireEvent.load(original)
    }
    const main = screen.getByRole('main')
    act(() => vi.advanceTimersByTime(6000))
    const placeholder = main.querySelector('.fy-preview')
    if (!placeholder) throw new Error('Missing temporary portrait')
    fireEvent.load(placeholder)
    expect(original).toBeInTheDocument()
    expect(original).toHaveAttribute('data-waiting', 'true')
    if (delay === 'decode') await act(async () => resolve())
    else fireEvent.load(original)
    expect(original).toHaveAttribute('data-waiting', 'false')
    expect(main.querySelector('.fy-etch')).toBeNull()
    expect(main.querySelector('.fy-effects')).toBeInTheDocument()
  }
)

it('retries a broken original once after the preview loads and keeps the same selection on recovery', async () => {
  enableMotion()
  await openStage()
  vi.useFakeTimers()
  const original = picture('Claude')
  fireEvent.error(original)
  const main = screen.getByRole('main')
  const placeholder = main.querySelector('.fy-preview')
  if (!placeholder) throw new Error('Missing preview')
  fireEvent.load(placeholder)
  act(() => vi.advanceTimersByTime(1500))
  const retry = picture('Claude')
  expect(retry).not.toBe(original)
  fireEvent.load(retry)
  expect(retry).toHaveAttribute('data-waiting', 'false')
  expect(main.querySelector('.fy-etch')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
})

function sizeArtwork(width: number, density = 1) {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
    1672
  )
  vi.stubGlobal('devicePixelRatio', density)
  return vi
    .spyOn(HTMLImageElement.prototype, 'clientWidth', 'get')
    .mockReturnValue(width)
}

it('upgrades the cropped image on a dense display while paused and keeps it when the tab hides', async () => {
  enableMotion()
  sizeArtwork(950)
  const user = await openStage()
  await user.click(screen.getByRole('button', { name: 'Pause animation' }))
  load('Claude')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-detail')).toBeNull()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  vi.stubGlobal('devicePixelRatio', 2)
  fireEvent.resize(window)
  expect(main.querySelector('.fy-detail')).toBeNull()
  hidden.mockReturnValue(false)
  fireEvent(document, new Event('visibilitychange'))
  await waitFor(() =>
    expect(main.querySelector('.fy-detail')).toBeInTheDocument()
  )
  const detail = main.querySelector<HTMLImageElement>('.fy-detail')
  if (!detail) throw new Error('Missing high density artwork')
  expect(detail).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-hd.webp')
  )
  let resolve!: () => void
  const decoded = new Promise<void>((done) => {
    resolve = done
  })
  detail.decode = () => decoded
  fireEvent.load(detail)
  expect(detail).toHaveAttribute('data-sharp', 'false')
  await act(async () => resolve())
  expect(detail).toHaveAttribute('data-sharp', 'true')
  hidden.mockReturnValue(true)
  fireEvent(document, new Event('visibilitychange'))
  expect(detail).toBeInTheDocument()
})

it('draws with the original and upgrades only the selected model on a large display', async () => {
  enableMotion()
  sizeArtwork(2581, 1.5)
  const user = await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  const first = main.querySelector('.fy-detail')
  expect(first).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-large.webp')
  )
  await user.click(screen.getByRole('button', { name: 'DeepSeek' }))
  await user.click(screen.getByRole('button', { name: 'Qwen' }))
  load('Qwen')
  const drawing = main.querySelector('.fy-etch')
  if (!drawing) throw new Error('Missing drawing')
  expect(drawing.querySelector('img')?.src).toBe(picture('Qwen').src)
  const detail = main.querySelector(
    '.fy-scene[data-character="qwen"] .fy-detail'
  )
  if (!detail) throw new Error('Missing large artwork during drawing')
  expect(detail).toHaveAttribute(
    'src',
    expect.stringContaining('/qwen-large.webp')
  )
  expect(main.querySelector('img[src$="-hd.webp"]')).toBeNull()
  fireEvent.load(detail)
  expect(drawing).toBeInTheDocument()
  finishAnimation(drawing)
  expect(detail).toHaveAttribute('data-sharp', 'true')
  expect(screen.getByRole('button', { name: 'Qwen' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

it('keeps the regular artwork if high resolution decoding fails with reduced motion', async () => {
  sizeArtwork(2200)
  await openStage()
  const main = screen.getByRole('main')
  const original = picture('Claude')
  fireEvent.load(original)
  const detail = main.querySelector<HTMLImageElement>('.fy-detail')
  if (!detail) throw new Error('Missing large-screen artwork')
  detail.decode = vi.fn().mockRejectedValue(new Error('decode'))
  fireEvent.load(detail)
  await waitFor(() => expect(detail).not.toBeInTheDocument())
  expect(original).toBeInTheDocument()
  expect(main.querySelector('.fy-preview')).toBeNull()
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it.each([
  { saveData: true },
  { effectiveType: '2g' },
  { effectiveType: 'slow-2g' },
])(
  'avoids the large asset on a constrained connection %o',
  async (connection) => {
    sizeArtwork(2200)
    await openStage()
    vi.stubGlobal('navigator', { connection })
    load('Claude')
    expect(picture('Claude')).toBeInTheDocument()
    expect(screen.getByRole('main').querySelector('.fy-detail')).toBeNull()
  }
)

it.each(['animated', 'paused', 'reduced'])(
  'upgrades a manual selection while the stage is partially visible with %s motion',
  async (motion) => {
    if (motion !== 'reduced') enableMotion()
    vi.stubGlobal('innerHeight', 1234)
    sizeArtwork(2581, 1.5)
    const user = await openStage()
    const main = screen.getByRole('main')
    vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, -423, 2482, 1234)
    )
    fireEvent.scroll(window)
    await waitFor(() =>
      expect(Number(main.style.getPropertyValue('--fy-orbit'))).toBeGreaterThan(
        0
      )
    )
    expect(main).toHaveAttribute('data-playing', 'false')
    if (motion === 'paused') {
      await user.click(screen.getByRole('button', { name: 'Pause animation' }))
    }
    await user.click(screen.getByRole('button', { name: 'Gemini' }))
    load('Gemini')
    const drawing = main.querySelector('.fy-etch')
    if (motion === 'animated') {
      if (!drawing) throw new Error('Missing manual drawing')
      finishAnimation(drawing)
    } else {
      expect(drawing).toBeNull()
    }
    expect(main).toHaveAttribute('data-playing', 'false')
    expect(main.querySelector('.fy-detail')).toHaveAttribute(
      'src',
      expect.stringContaining('/gemini-large.webp')
    )
  }
)

it('defers retries and high resolution while offscreen and resumes them when partly visible', async () => {
  enableMotion()
  vi.stubGlobal('innerHeight', 1234)
  sizeArtwork(2581, 1.5)
  await openStage()
  const main = screen.getByRole('main')
  const rect = vi.spyOn(main, 'getBoundingClientRect')
  rect.mockReturnValue(new DOMRect(0, -1234, 2482, 1234))
  fireEvent.scroll(window)
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'false'))
  vi.useFakeTimers()
  const original = picture('Claude')
  fireEvent.error(original)
  const preview = main.querySelector('.fy-preview')
  if (!preview) throw new Error('Missing preview')
  fireEvent.load(preview)
  act(() => vi.advanceTimersByTime(1500))
  expect(picture('Claude')).toBe(original)
  rect.mockReturnValue(new DOMRect(0, -423, 2482, 1234))
  fireEvent.scroll(window)
  act(() => vi.advanceTimersToNextFrame())
  act(() => vi.advanceTimersByTime(1500))
  const retry = picture('Claude')
  expect(retry).not.toBe(original)
  rect.mockReturnValue(new DOMRect(0, -1234, 2482, 1234))
  fireEvent.scroll(window)
  act(() => vi.advanceTimersToNextFrame())
  fireEvent.load(retry)
  expect(main.querySelector('.fy-detail')).toBeNull()
  rect.mockReturnValue(new DOMRect(0, -423, 2482, 1234))
  fireEvent.scroll(window)
  act(() => vi.advanceTimersToNextFrame())
  expect(main.querySelector('.fy-detail')).toBeInTheDocument()
  expect(main.querySelector('.fy-etch')).toBeNull()
})

it('keeps the sharp phone portrait through wallpaper upgrade and does not downgrade on exit', async () => {
  vi.stubGlobal('innerWidth', 390)
  const width = sizeArtwork(945, 3)
  const user = await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  const hd = main.querySelector('.fy-detail')
  if (!hd) throw new Error('Missing phone artwork')
  expect(hd).toHaveAttribute('src', expect.stringContaining('/claude-hd.webp'))
  fireEvent.load(hd)
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  width.mockReturnValue(1500)
  vi.useFakeTimers()
  fireEvent.resize(window)
  act(() => vi.advanceTimersByTime(250))
  const large = main.querySelector('img[src$="/claude-large.webp"]')
  if (!large) throw new Error('Missing wallpaper artwork')
  expect(hd).toHaveAttribute('data-sharp', 'true')
  fireEvent.load(large)
  expect(hd).not.toBeInTheDocument()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  width.mockReturnValue(945)
  fireEvent.resize(window)
  act(() => vi.advanceTimersByTime(250))
  expect(main.querySelectorAll('.fy-detail')).toHaveLength(1)
  expect(large).toHaveAttribute('data-sharp', 'true')
})

it('resumes after a slow connection and falls back one tier when the largest file fails', async () => {
  sizeArtwork(2581, 1.5)
  await openStage()
  const connection = Object.assign(new EventTarget(), { effectiveType: '2g' })
  vi.stubGlobal('navigator', { connection })
  const main = screen.getByRole('main')
  load('Claude')
  expect(main.querySelector('.fy-detail')).toBeNull()
  connection.effectiveType = '4g'
  act(() => connection.dispatchEvent(new Event('change')))
  const large = main.querySelector('img[src$="/claude-large.webp"]')
  if (!large) throw new Error('Missing large artwork on recovery')
  fireEvent.error(large)
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-hd.webp')
  )
})

it('sharpens a 3g selection immediately without exceeding the low memory tier', async () => {
  sizeArtwork(2581, 1.5)
  await openStage()
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {
    connection: { effectiveType: '3g' },
    deviceMemory: 2,
  })
  load('Claude')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-hd.webp')
  )
})

it('rechecks the selected artwork when only monitor density changes', async () => {
  sizeArtwork(1600)
  await openStage()
  vi.useFakeTimers()
  const density = new EventTarget() as MediaQueryList
  const match = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query.includes('resolution') ? density : match(query)
  )
  load('Claude')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-detail')).toBeNull()
  vi.stubGlobal('devicePixelRatio', 2)
  act(() => {
    density.dispatchEvent(new Event('change'))
    vi.advanceTimersByTime(250)
  })
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-hd.webp')
  )
})

it('reconsiders a low effective rating with high estimated throughput after the selection settles', async () => {
  sizeArtwork(2200)
  await openStage()
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {
    connection: { effectiveType: '2g', downlink: 8 },
  })
  load('Claude')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-detail')).toBeNull()
  act(() => vi.advanceTimersByTime(1500))
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-hd.webp')
  )
})

it.each([true, false])(
  'moves keyboard focus between the two homepage sections with reduced motion %s',
  async (reduced) => {
    if (!reduced) enableMotion()
    const user = await openStage('Claude', true)
    const main = screen.getByRole('main')
    const access = screen.getByRole('region', {
      name: 'Connect to 枫莹 API',
    })
    Object.defineProperty(main, 'scrollIntoView', { value: vi.fn() })
    Object.defineProperty(access, 'scrollIntoView', { value: vi.fn() })
    const down = screen.getByRole('button', { name: 'Get started' })
    down.focus()
    await user.keyboard('{Enter}')
    expect(access).toHaveFocus()
    expect(access.scrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: reduced ? 'instant' : 'smooth',
    })
    await user.click(screen.getByRole('button', { name: 'Back to Home' }))
    expect(main).toHaveFocus()
    expect(main.scrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: reduced ? 'instant' : 'smooth',
    })
  }
)

it('keeps one address and directs visitors to the unfiltered catalog and protected key route', async () => {
  await openStage('Claude', true)
  const access = screen.getByRole('region', { name: 'Connect to 枫莹 API' })
  expect(access).toHaveTextContent('https://api.fengying.xin/v1')
  expect(
    screen.getByRole('button', { name: 'Copy API URL' })
  ).toHaveTextContent('https://api.fengying.xin/v1')
  for (const [name, href] of [
    ['View integration guide', '/about'],
    ['Sign in to get an API key', '/keys'],
    ['Wallet', '/wallet'],
    ['Models & pricing', '/pricing'],
  ]) {
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
  }
  expect(access.querySelector('a[href*="group="]')).toBeNull()
})

it('shows key management to a signed-in visitor', async ({
  onTestFinished,
}) => {
  useAuthStore.getState().auth.setUser({ id: 3, username: 'visitor', role: 1 })
  onTestFinished(() => useAuthStore.getState().auth.reset())
  await openStage()
  expect(screen.getByRole('link', { name: 'Manage Keys' })).toHaveAttribute(
    'href',
    '/keys'
  )
  expect(
    screen.queryByRole('link', { name: 'Sign in to get an API key' })
  ).toBeNull()
})

it('requests only ultra on a high density desktop and falls back to large on decode failure', async () => {
  sizeArtwork(2581, 2)
  await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  expect(main.querySelectorAll('.fy-detail')).toHaveLength(1)
  const ultra = main.querySelector<HTMLImageElement>(
    'img[src$="/claude-ultra.webp"]'
  )
  if (!ultra) throw new Error('Missing ultra portrait')
  ultra.decode = vi.fn().mockRejectedValue(new Error('decode'))
  fireEvent.load(ultra)
  await waitFor(() =>
    expect(main.querySelector('.fy-detail')).toHaveAttribute(
      'src',
      expect.stringContaining('/claude-large.webp')
    )
  )
  expect(picture('Claude')).toBeInTheDocument()
})

it('upgrades the large desktop on entering wallpaper and keeps the decoded frame until ready', async () => {
  sizeArtwork(2581, 1.5)
  const user = await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  const large = main.querySelector('img[src$="/claude-large.webp"]')
  if (!large) throw new Error('Missing large portrait')
  fireEvent.load(large)
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  const ultra = main.querySelector('img[src$="/claude-ultra.webp"]')
  if (!ultra) throw new Error('Missing wallpaper upgrade')
  expect(large).toHaveAttribute('data-sharp', 'true')
  fireEvent.load(ultra)
  expect(main.querySelectorAll('.fy-detail')).toHaveLength(1)
  expect(ultra).toHaveAttribute('data-sharp', 'true')
  await user.keyboard('{Escape}')
  expect(ultra).toBeInTheDocument()
})

it('removes controls from keyboard navigation before they cross the fixed header and restores them on return', async () => {
  enableMotion()
  await openStage()
  const main = screen.getByRole('main')
  const story = main.querySelector('.fy-story')
  const actions = main.querySelector('.fy-actions')
  const deck = main.querySelector('.fy-deck')
  if (!story || !actions || !deck) throw new Error('Missing stage controls')
  const stageRect = vi.spyOn(main, 'getBoundingClientRect')
  const actionRect = vi.spyOn(actions, 'getBoundingClientRect')
  const deckRect = vi.spyOn(deck, 'getBoundingClientRect')
  stageRect.mockReturnValue(new DOMRect(0, -610, 1280, 720))
  actionRect.mockReturnValue(new DOMRect(0, -200, 360, 48))
  deckRect.mockReturnValue(new DOMRect(0, -10, 1200, 120))
  fireEvent.scroll(window)
  await waitFor(() => expect(deck).toHaveAttribute('inert'))
  expect(story).toHaveAttribute('inert')
  stageRect.mockReturnValue(new DOMRect(0, 0, 1280, 720))
  actionRect.mockReturnValue(new DOMRect(0, 410, 360, 48))
  deckRect.mockReturnValue(new DOMRect(0, 600, 1200, 120))
  fireEvent.scroll(window)
  await waitFor(() => expect(deck).not.toHaveAttribute('inert'))
  expect(story).not.toHaveAttribute('inert')
})

it('does not download second scenes while a tiny scroll still lets the carousel run', async () => {
  enableMotion()
  vi.stubGlobal('innerHeight', 720)
  await openStage()
  vi.useFakeTimers()
  const main = screen.getByRole('main')
  const rect = vi.spyOn(main, 'getBoundingClientRect')
  const expose = (amount: number) => {
    rect.mockReturnValue(new DOMRect(0, -amount, 1280, 720))
    fireEvent.scroll(window)
    act(() => vi.advanceTimersByTime(32))
    act(() => vi.advanceTimersByTime(150))
  }
  for (const amount of [1, 11]) {
    expose(amount)
    expect(main).toHaveAttribute('data-playing', 'true')
    expect(document.querySelector('.fy-orbit-art img')).toBeNull()
  }
  expose(12)
  expect(main).toHaveAttribute('data-playing', 'false')
  expect(document.querySelector('.fy-orbit-art img')).toHaveAttribute(
    'fetchpriority',
    'low'
  )
})

it('loads just the selected backdrop on scroll and keeps key actions after an image error', async () => {
  enableMotion()
  vi.stubGlobal('innerHeight', 720)
  const user = await openStage()
  load('Claude')
  const main = screen.getByRole('main')
  const images = () =>
    document.querySelectorAll<HTMLImageElement>('.fy-orbit-art img')
  expect(images()).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Gemini' }))
  load('Gemini')
  expect(images()).toHaveLength(0)
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, -360, 1280, 720)
  )
  fireEvent.scroll(window)
  await waitFor(() => expect(images()).toHaveLength(1))
  const image = images()[0]
  expect(image.src).toContain('/orbit/gemini.webp')
  expect(image).toHaveAttribute('fetchpriority', 'low')
  fireEvent.error(image)
  expect(screen.getByRole('button', { name: 'Copy API URL' })).toBeEnabled()
  expect(
    screen.getByRole('link', { name: 'Sign in to get an API key' })
  ).toHaveAttribute('href', '/keys')
})

it('reveals the access section progressively on large screens and reverses on scroll back', async () => {
  enableMotion()
  vi.stubGlobal('innerHeight', 1200)
  await openStage()
  const main = screen.getByRole('main')
  const rect = vi.spyOn(main, 'getBoundingClientRect')
  const progress = () => Number(main.style.getPropertyValue('--fy-access'))
  for (const offset of [600, 1000, 600, 0]) {
    rect.mockReturnValue(new DOMRect(0, -offset, 2482, 1200))
    fireEvent.scroll(window)
    await waitFor(() => {
      if (offset === 600) {
        expect(Number(main.style.getPropertyValue('--fy-lead'))).toBe(1)
        expect(Number(main.style.getPropertyValue('--fy-hero'))).toBeCloseTo(
          0.5,
          2
        )
        expect(progress()).toBeGreaterThan(0)
        expect(progress()).toBeLessThan(1)
      } else {
        expect(progress()).toBe(offset ? 1 : 0)
      }
    })
  }
})

it('ignores arrow keys after returning home and scrolling away with focus on the stage', async () => {
  enableMotion()
  const user = await openStage('Claude', true)
  const main = screen.getByRole('main')
  load('Claude')
  const back = screen.getByRole('button', { name: 'Back to Home' })
  expect(back).toHaveAttribute('aria-label', 'Back to Home')
  expect(screen.getByRole('button', { name: 'Get started' })).toHaveAttribute(
    'aria-label',
    'Get started'
  )
  await user.click(back)
  expect(main).toHaveFocus()
  vi.spyOn(main, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, -720, 1280, 720)
  )
  fireEvent.scroll(window)
  await waitFor(() => expect(main).toHaveAttribute('data-playing', 'false'))
  await user.keyboard('{ArrowRight}')
  expect(main).toHaveAttribute('data-loading', 'false')
  expect(main.querySelector('img[src$="/deepseek.webp"]')).toBeNull()
})

it('blocks a swipe on the remaining strip of the mobile stage but restores it in wallpaper mode', async () => {
  vi.stubGlobal('innerHeight', 844)
  vi.stubGlobal('innerWidth', 390)
  const user = await openStage()
  load('Claude')
  const main = screen.getByRole('main')
  const deck = main.querySelector('.fy-deck')
  if (!deck) throw new Error('Missing controls')
  const rect = vi.spyOn(main, 'getBoundingClientRect')
  const controls = vi.spyOn(deck, 'getBoundingClientRect')
  const swipe = () => {
    fireEvent.touchStart(main, { touches: [{ clientX: 280, clientY: 125 }] })
    fireEvent.touchEnd(main, {
      changedTouches: [{ clientX: 50, clientY: 123 }],
    })
  }
  rect.mockReturnValue(new DOMRect(0, -660, 390, 844))
  controls.mockReturnValue(new DOMRect(0, 8, 390, 122))
  fireEvent.scroll(window)
  await waitFor(() => expect(deck).toHaveAttribute('inert'))
  swipe()
  expect(main).toHaveAttribute('data-loading', 'false')
  rect.mockReturnValue(new DOMRect(0, 0, 390, 844))
  controls.mockReturnValue(new DOMRect(0, 710, 390, 122))
  fireEvent.scroll(window)
  await waitFor(() => expect(deck).not.toHaveAttribute('inert'))
  await user.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
  swipe()
  load('DeepSeek')
  expect(screen.getByRole('heading', { name: 'DeepSeek' })).toBeInTheDocument()
})

it('distinguishes the local docs shortcut and leaves independent navigation intact', () => {
  const about = { title: 'About', href: '/about' }
  const docs = {
    title: 'Docs',
    href: 'https://api.fengying.xin/about',
    external: true,
  }
  const other = { ...docs, href: 'https://example.org/about' }
  expect(guideLinks([docs, about, other])).toEqual([
    { ...docs, href: '/about#clients' },
    about,
    other,
  ])
  expect(guideLinks([docs])).toEqual([docs])
})

it('preloads the same random original the homepage mounts before any setup or rendering', async () => {
  sessionStorage.setItem('fengying.home.lastCharacter', 'claude')
  vi.spyOn(Math, 'random').mockReturnValue(0.8)
  preloadHomePortrait()
  preloadHomePortrait()
  expect(openingModel()).toBe('qwen')
  const hints = document.head.querySelectorAll<HTMLLinkElement>(
    'link[rel="preload"][as="image"]'
  )
  expect(hints).toHaveLength(1)
  expect(hints[0].href).toMatch(/\/qwen\.webp$/)
  await openStage('Qwen', true)
  expect(picture('Qwen').src).toBe(hints[0].href)
  cleanup()
  await openStage('Claude')
})

it('starts detail immediately after the original on fast 3g and keeps the current selection until then', async () => {
  enableMotion()
  sizeArtwork(2581, 1.5)
  await openStage()
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {
    connection: { effectiveType: '3g', downlink: 8 },
  })
  load('Claude')
  const main = screen.getByRole('main')
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-large.webp')
  )
  fireEvent.click(screen.getByRole('button', { name: 'Gemini' }))
  fireEvent.resize(window)
  act(() => vi.advanceTimersByTime(2000))
  expect(main.querySelector('img[src$="/gemini-large.webp"]')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
  load('Gemini')
  expect(
    main.querySelector('img[src$="/gemini-large.webp"]')
  ).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Gemini' })).toBeVisible()
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('/gemini.webp')
  )
})

it('skips non-home paths and hidden starts and keeps the site selection scoped', () => {
  expect(isFengyingHost('api.fengying.xin')).toBe(true)
  expect(isFengyingHost('api.fy-meow.com')).toBe(false)
  expect(isFengyingHost('example.org')).toBe(false)
  const previous = location.href
  try {
    history.replaceState(null, '', '/pricing')
    preloadHomePortrait()
    expect(document.head.querySelector('link[as="image"]')).toBeNull()
  } finally {
    history.replaceState(null, '', previous)
  }
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  preloadHomePortrait()
  expect(document.head.querySelector('link[as="image"]')).toBeNull()
})

it('uses the preloaded portrait even when session storage is disabled', async () => {
  vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
    throw new Error('disabled')
  })
  vi.spyOn(Math, 'random').mockReturnValue(0.51)
  preloadHomePortrait()
  const hint = document.head.querySelector<HTMLLinkElement>('link[as="image"]')
  await openStage('Gemini', true)
  expect(picture('Gemini').src).toBe(hint?.href)
  expect(hint).not.toBeInTheDocument()
})

it('keeps the original first on unknown networks and never upgrades a failed preview', async () => {
  sizeArtwork(2581, 1.5)
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await openStage()
  const main = screen.getByRole('main')
  act(() => vi.advanceTimersByTime(1000))
  expect(main.querySelector('.fy-detail')).toBeNull()
  fireEvent.error(picture('Claude'))
  const thumbnail = main.querySelector('.fy-preview')
  if (!thumbnail) throw new Error('Missing temporary preview')
  fireEvent.load(thumbnail)
  act(() => vi.advanceTimersByTime(1500))
  expect(main.querySelector('.fy-detail')).toBeNull()
  load('Claude')
  expect(main.querySelector('.fy-detail')).toHaveAttribute(
    'src',
    expect.stringContaining('/claude-large.webp')
  )
})

it.each([1.5, 2])(
  'loads Qwen immediately on low-downlink 3g at DPR %s and reserves ultra for wallpaper',
  async (dpr) => {
    vi.stubGlobal('innerWidth', 2482)
    sizeArtwork(2581, dpr)
    await openStage()
    vi.useFakeTimers()
    vi.stubGlobal('navigator', {
      connection: { effectiveType: '3g', downlink: 0.45 },
      deviceMemory: 8,
    })
    const main = screen.getByRole('main')
    fireEvent.click(screen.getByRole('button', { name: 'Qwen' }))
    load('Qwen')
    const large = main.querySelector('.fy-detail')
    if (!large) throw new Error('Expected immediate 4480 request')
    expect(large).toHaveAttribute(
      'src',
      expect.stringContaining('/qwen-large.webp')
    )
    fireEvent.load(large)
    fireEvent.click(screen.getByRole('button', { name: 'Wallpaper mode' }))
    const ultra = main.querySelector('img[src$="/qwen-ultra.webp"]')
    if (!ultra) throw new Error('Expected 5760 wallpaper request')
    expect(large).toHaveAttribute('data-sharp', 'true')
    fireEvent.error(ultra)
    expect(main.querySelector('.fy-detail')).toBe(large)
    expect(main.querySelectorAll('.fy-detail')).toHaveLength(1)
  }
)

it('draws Grok on keyboard wrap and advances from the seventh portrait to the first', async () => {
  enableMotion()
  await openStage()
  const main = screen.getByRole('main')
  load('Claude')
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
  load('Grok')
  expect(main.querySelector('.fy-maker')).toHaveTextContent('xAI')
  expect(main.querySelector('.fy-current')).toHaveTextContent('Grok')
  expect(main.querySelector('.fy-current small')).toHaveTextContent('07 / 07')
  expect(main.querySelector('.fy-etch img')).toHaveAttribute(
    'src',
    expect.stringContaining('/grok.webp')
  )
  expect(
    screen.getByText('Change sides. Does the argument still hold?')
  ).toHaveAttribute('aria-hidden', 'false')
  const drawing = main.querySelector('.fy-etch')
  const progress = main.querySelector('.fy-track i')
  const previous = main.querySelector('[data-outgoing="true"]')
  if (!drawing || !progress || !previous) {
    throw new Error('Missing seventh entry')
  }
  finishAnimation(previous)
  finishAnimation(drawing)
  finishAnimation(progress)
  load('Claude')
  expect(screen.getByRole('button', { name: 'Claude' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

it('recovers from the last failed portrait to the first without fetching the whole cast', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.99)
  preloadHomePortrait()
  await openStage('Grok', true)
  const main = screen.getByRole('main')
  expect(main.querySelectorAll('.fy-ink')).toHaveLength(1)
  expect(main.querySelectorAll('.fy-portrait img')).toHaveLength(7)
  expect(main.querySelector('.fy-detail')).toBeNull()
  fireEvent.error(picture('Grok'))
  const thumb = main.querySelector('.fy-preview')
  if (!thumb) throw new Error('Missing Grok preview')
  expect(thumb).toHaveAttribute(
    'src',
    expect.stringContaining('grok-thumb.webp')
  )
  fireEvent.error(thumb)
  load('Claude')
  expect(screen.getByRole('heading', { name: 'Claude' })).toBeVisible()
})
