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
import { useEffect, useState, type RefObject } from 'react'

import type { Character } from './themes'

const tiers = ['ultra', 'large', 'hd'] as const
type Tier = (typeof tiers)[number]
type Layers = Partial<Record<Tier, 'loading' | 'ready' | 'failed'>>
type Network = EventTarget & {
  saveData?: boolean
  effectiveType?: string
  downlink?: number
}

interface DetailProps {
  sources: Pick<Character, Tier>
  original: RefObject<HTMLImageElement | null>
  enabled: boolean
  wallpaper: boolean
}

// 只给当前已解码的角色加清晰层，原画继续独立承担描线和加载失败时的显示。
export function Detail(props: DetailProps) {
  const [layers, setLayers] = useState<Layers>({})

  const ready = tiers.find((tier) => layers[tier] === 'ready')
  const loading = tiers.find((tier) => layers[tier] === 'loading')

  useEffect(() => {
    const image = props.original.current
    if (!props.enabled || !image || ready === 'ultra' || loading) return
    const { connection, deviceMemory } = navigator as Navigator & {
      connection?: Network
      deviceMemory?: number
    }
    let timer = 0
    let waitingForNetwork = false
    let density: MediaQueryList | undefined

    function measure() {
      if (!image || document.hidden || connection?.saveData) return
      if (!density?.matches) {
        density?.removeEventListener('change', resize)
        density = window.matchMedia(
          `(resolution: ${window.devicePixelRatio}dppx)`
        )
        density.addEventListener('change', resize)
      }
      // 按整幅图而非手机可见区域计算，为 fy-zoom 的峰值留出 3%。
      const pixels = image.clientWidth * window.devicePixelRatio * 1.03
      if (pixels <= image.naturalWidth) return
      let target: Tier = 'hd'
      if (pixels > image.naturalWidth * 2 && (deviceMemory ?? 4) > 2) {
        target = 'large'
        // 手机壁纸按高度裁切，完整画幅很宽，但屏幕只展示其中一小段。
        const spacious = window.innerWidth >= 1024 && (deviceMemory ?? 8) >= 8
        const fast =
          !connection?.effectiveType || connection.effectiveType === '4g'
        // 主动进入大屏壁纸时，3g 也允许升档。普通浏览仍按快网门槛。
        const wallpaper =
          props.wallpaper &&
          pixels > 3344 &&
          (fast || connection?.effectiveType === '3g')
        if (spacious && ((fast && pixels > 4480) || wallpaper)) {
          target = 'ultra'
        }
      }
      const tier = tiers
        .slice(tiers.indexOf(target))
        .find((item) => layers[item] !== 'failed')
      if (!tier || (ready && tiers.indexOf(tier) >= tiers.indexOf(ready))) {
        return
      }
      setLayers((current) => ({ ...current, [tier]: 'loading' }))
    }

    function schedule() {
      window.clearTimeout(timer)
      waitingForNetwork = false
      // 仅对下行估计和 2g 评级不一致的网络延迟增强，原画始终优先。
      const network = connection?.effectiveType
      const slow = network === 'slow-2g' || network === '2g'
      if (slow && (connection?.downlink ?? 0) <= 2) return
      if (slow) {
        waitingForNetwork = true
        timer = window.setTimeout(() => {
          waitingForNetwork = false
          measure()
        }, 1200)
      } else {
        measure()
      }
    }

    function resize() {
      // 已排队的测量会读取最新宽度，避免初次 ResizeObserver 回调重置等待。
      if (waitingForNetwork) return
      window.clearTimeout(timer)
      timer = window.setTimeout(schedule, 120)
    }

    schedule()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(image)
    window.addEventListener('resize', resize)
    connection?.addEventListener?.('change', schedule)
    return () => {
      window.clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      density?.removeEventListener('change', resize)
      connection?.removeEventListener?.('change', schedule)
    }
  }, [props.enabled, props.original, props.wallpaper, layers, ready, loading])

  function failed(tier: Tier) {
    setLayers((current) => ({ ...current, [tier]: 'failed' }))
  }

  async function reveal(image: HTMLImageElement, tier: Tier) {
    try {
      if (image.decode) await image.decode()
      if (image.isConnected) {
        setLayers((current) => ({ ...current, [tier]: 'ready' }))
      }
    } catch {
      if (image.isConnected) failed(tier)
    }
  }

  // 只保留最高已解码档和新请求，切换完成即释放上一档。
  return [ready, loading].map((tier) => {
    if (!tier) return null
    return (
      <img
        key={tier}
        className='fy-detail'
        alt=''
        src={props.sources[tier]}
        data-sharp={tier === ready}
        data-upgraded={tiers.some(
          (item) => item !== tier && layers[item] === 'ready'
        )}
        decoding='async'
        draggable={false}
        onLoad={(event) => void reveal(event.currentTarget, tier)}
        onError={() => failed(tier)}
      />
    )
  })
}
