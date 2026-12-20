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
import { useCallback, useEffect, useState, type RefObject } from 'react'

import { openingModel, rememberModel } from './opening'
import { orbitPainter, progressBetween } from './orbit'
import { cast } from './themes'

interface View {
  active: number
  missing: boolean
  loaded: boolean
  entry: 'initial' | 'switch' | null
  skipIntro: boolean
  pending: number | null
  previous: number | null
  cycle: number
  auto: false | 'advance' | 'retry'
  next: number
}

function currentView(active: number): View {
  return {
    active,
    missing: false,
    loaded: false,
    entry: null,
    skipIntro: false,
    pending: null,
    previous: null,
    cycle: 0,
    auto: false,
    next: active + 1,
  }
}

function request(view: View, target: number, auto: View['auto']): View {
  const candidate = (target + cast.length) % cast.length
  // 连续失败后跨过队尾，避免把当前角色当成下一次轮播目标。
  const index =
    auto && candidate === view.active
      ? (candidate + 1) % cast.length
      : candidate
  const same = index === view.active && !view.missing
  if (same && view.pending === null) return view
  return {
    ...view,
    previous: index === view.previous ? null : view.previous,
    pending: same ? null : index,
    skipIntro: false,
    cycle: view.cycle + 1,
    auto: same ? false : auto,
  }
}

export function useStage(
  stage: RefObject<HTMLElement | null>,
  still: boolean,
  wallpaper: boolean
) {
  const [view, setView] = useState(() => {
    const first = openingModel()
    return currentView(cast.findIndex((item) => item.id === first))
  })
  const [position, setPosition] = useState(document.hidden ? 'away' : 'hero')
  const [atAccess, setAtAccess] = useState(false)
  const atHero = position === 'hero'
  const visible = position !== 'away'
  const playing = !still && atHero
  const { active, pending, previous, auto, entry } = view
  // 接入区停止轮播，画面仍在视口时保留用户主动切换的演出。
  const stop = still || !visible
  if (
    (stop && (!view.skipIntro || previous !== null || entry !== null)) ||
    (!playing && (auto || entry === 'initial'))
  ) {
    setView({
      ...view,
      previous: null,
      entry: null,
      skipIntro: stop || pending === null,
      pending: auto ? null : pending,
      auto: false,
    })
  }

  useEffect(() => {
    stage.current
      ?.closest<HTMLElement>('.fy-home')
      ?.style.setProperty('--fy-tint', cast[active].accent)
    rememberModel(cast[active].id)
  }, [active, stage])

  useEffect(() => {
    const node = stage.current
    if (!node) return
    const home = node.closest<HTMLElement>('.fy-home') ?? node
    const nav = home.querySelector('header nav')
    const story = node.querySelector<HTMLElement>('.fy-story')
    const actions = node.querySelector('.fy-actions')
    const deck = node.querySelector<HTMLElement>('.fy-deck')
    const paint = wallpaper ? undefined : orbitPainter(node, cast[active])
    let frame = 0
    function update() {
      frame = 0
      if (!node) return
      const { top, bottom, height } = node.getBoundingClientRect()
      // 控件贴近固定导航前整组退场，回滚即恢复。先读完几何信息再写样式。
      const limit = (nav?.getBoundingClientRect().bottom ?? 0) + 12
      const actionBounds = actions?.getBoundingClientRect()
      const deckBounds = deck?.getBoundingClientRect()
      const offset = height ? Math.max(0, -top / height) : 0
      // 大屏滚到底可能仍露出大半张画。按接入区实际进入视口的距离停播。
      const exposed = Math.max(0, Math.min(-top, innerHeight - bottom))
      const progress = Math.min(1, exposed / innerHeight)
      const enteringAccess = exposed >= 12
      setAtAccess(!document.hidden && enteringAccess)
      if (!document.hidden && bottom > -innerHeight && top < innerHeight) {
        paint?.(progress, still)
      }
      if (document.hidden || (height && (bottom <= 0 || top >= innerHeight))) {
        setPosition('away')
      } else {
        setPosition(enteringAccess ? 'partial' : 'hero')
      }
      const fade = (bounds: DOMRect | undefined, distance: number) => {
        if (wallpaper || top >= 0 || !bounds?.height) return 1
        return Math.min(1, Math.max(0, (bounds.top - limit) / distance))
      }
      const storyOpacity = fade(actionBounds, Math.min(180, height * 0.21))
      const deckOpacity = Math.min(
        fade(deckBounds, 90),
        still || wallpaper ? 1 : 1 - progressBetween(progress, 0.43, 0.88)
      )
      story?.toggleAttribute('inert', storyOpacity <= 0.04)
      deck?.toggleAttribute('inert', deckOpacity <= 0.04)
      home.style.setProperty('--fy-story-opacity', String(storyOpacity))
      home.style.setProperty('--fy-deck-opacity', String(deckOpacity))
      home.toggleAttribute('data-scrolled', top < -20)
      home.style.setProperty(
        '--fy-scroll',
        String(still || wallpaper ? 0 : Math.min(offset, 1))
      )
      const show = (start: number, end: number) =>
        String(still ? 1 : progressBetween(progress, start, end))
      home.style.setProperty(
        '--fy-hero',
        String(still ? 1 : 1 - progressBetween(progress, 0.22, 0.78))
      )
      home.style.setProperty('--fy-orbit', show(0.07, 0.57))
      home.style.setProperty('--fy-lead', show(0.3, 0.5))
      home.style.setProperty('--fy-address', show(0.32, 0.68))
      home.style.setProperty('--fy-access', show(0.34, 0.8))
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function visibility() {
      if (!document.hidden) return schedule()
      setPosition('away')
      setAtAccess(false)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, stage, still, wallpaper])

  const step = useCallback(
    (delta: number) => {
      // 舞台可能仍露出一小段，横滑和方向键与选角栏共用退场边界。
      if (
        !visible ||
        (!wallpaper && stage.current?.querySelector('.fy-deck[inert]'))
      ) {
        return
      }
      setView((current) =>
        request(current, (current.pending ?? current.active) + delta, false)
      )
    },
    [stage, visible, wallpaper]
  )

  const failed = useCallback((index: number) => {
    setView((current) => {
      if (current.pending === index) {
        // 自动轮播只立即跳过一个失效角色，避免弱网时连发全组请求。
        if (current.auto === 'advance') {
          return request(current, index + 1, 'retry')
        }
        return {
          ...current,
          pending: null,
          auto: false,
          next:
            current.auto || current.missing ? index + 1 : current.active + 1,
        }
      }
      if (current.active !== index || current.missing) return current
      // 原画和缩略图都不可用时只补试一张，不抢占已有的手动选择。
      const empty = { ...current, missing: true, loaded: false }
      return current.pending === null ? request(empty, index + 1, false) : empty
    })
  }, [])

  const ready = useCallback((index: number, fallback: boolean) => {
    setView((current) => {
      const animate = !current.skipIntro && !fallback
      if (current.pending === index) {
        const switching = current.active !== index
        return {
          ...currentView(index),
          cycle: current.cycle,
          loaded: true,
          previous:
            animate && switching && current.loaded ? current.active : null,
          entry: animate && switching ? 'switch' : null,
        }
      }
      if (index !== current.active || current.loaded) return current
      return {
        ...current,
        loaded: true,
        entry: animate && current.pending === null ? 'initial' : null,
      }
    })
  }, [])

  return {
    ...view,
    playing,
    atHero,
    atAccess,
    visible,
    step,
    failed,
    ready,
    select: (index: number) =>
      setView((current) => request(current, index, false)),
    advance: () => {
      if (!playing) return
      setView((current) =>
        current.pending === null
          ? request(current, current.next, 'advance')
          : current
      )
    },
    finish: (index: number) => {
      setView((current) => {
        if (current.previous === index) return { ...current, previous: null }
        if (current.active === index && current.entry) {
          return { ...current, entry: null }
        }
        return current
      })
    },
  }
}
