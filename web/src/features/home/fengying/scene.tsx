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
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react'

import { animateAir } from './air'
import { Detail } from './detail'
import { cast, type Character } from './themes'

// 与画中书页、鲸尾、月弧、星轨、书脊、扇骨、斧刃和胸针对位的高光。
const highlights = {
  claude: 'M290 920Q842 598 1264 840Q1437 701 1690 661',
  deepseek: 'M1325 125Q1421 187 1504 193Q1522 93 1650 24',
  chatgpt:
    'M609 280C518 239 693 150 868 102M1155 719C1144 707 1144 685 1174 669Q1187 638 1216 657Q1249 651 1249 690',
  gemini: 'M1254 879C1374 948 1805 590 1573 654Q1418 691 1299 807',
  glm: 'M1204 877L1297 639L1467 689',
  qwen: 'M608 666Q843 370 1098 644',
  grok: 'M449 12C408 69 386 136 404 204C422 269 469 321 539 362M1145 674C1146 635 1197 643 1215 674Q1228 700 1192 713',
}

// 线稿与原图使用同一取景框。仅待机装饰需要避开眼睛。
function Drawing(props: { scene: Character; onFinish: () => void }) {
  const filter = useId()
  return (
    <div
      className='fy-etch'
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && !event.pseudoElement) {
          props.onFinish()
        }
      }}
    >
      <svg width='0' height='0' aria-hidden='true'>
        <defs>
          <filter
            id={filter}
            colorInterpolationFilters='sRGB'
            x='0%'
            y='0%'
            width='100%'
            height='100%'
          >
            <feColorMatrix type='saturate' values='0' />
            <feConvolveMatrix
              order='3'
              kernelMatrix='-1 -1 -1 -1 8 -1 -1 -1 -1'
              divisor='0.8'
              preserveAlpha='true'
            />
          </filter>
        </defs>
      </svg>
      <img
        alt=''
        draggable={false}
        src={props.scene.src}
        style={{ filter: `url(#${filter}) grayscale(1)` }}
      />
    </div>
  )
}

function Atmosphere({ scene }: { scene: Character }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) return animateAir(canvas.current, scene)
  }, [scene])
  return (
    <div className='fy-effects'>
      <svg className='fy-trail' viewBox='0 0 1672 941'>
        <path
          className='fy-trace'
          d={highlights[scene.id]}
          pathLength='1'
          fill='none'
          stroke='white'
          strokeWidth='2.5'
          strokeLinecap='round'
        />
      </svg>
      <canvas ref={canvas} />
    </div>
  )
}

type SceneProps = {
  index: number
  playing: boolean
  loaded: boolean
  enhance: boolean
  wallpaper: boolean
  allowPreview: boolean
  intro: boolean
  pending: boolean
  outgoing: boolean
  onReady: (index: number, fallback: boolean) => void
  onFailure: (index: number) => void
  onFinish: () => void
}

export function Scene(props: SceneProps) {
  const {
    index,
    playing,
    intro,
    loaded,
    allowPreview,
    pending,
    outgoing,
    onReady,
    onFailure,
    onFinish,
  } = props
  const scene = cast[index]
  const original = useRef<HTMLImageElement>(null)
  const [preview, setPreview] = useState<'slow' | 'error' | 'restored' | null>(
    null
  )
  const [retry, setRetry] = useState(false)
  const fallback = preview === 'slow' || preview === 'error'
  // 退场过程中反向选择会复用同一个 img，浏览器不会再触发 load。
  const wasOutgoing = useRef(false)
  useLayoutEffect(() => {
    if (pending && wasOutgoing.current) onReady(index, fallback)
    wasOutgoing.current = outgoing
  }, [index, pending, outgoing, fallback, onReady])

  function failed() {
    if (!allowPreview || retry) {
      onFailure(index)
      return
    }
    setPreview('error')
  }

  useEffect(() => {
    if (loaded) return
    const timer = window.setTimeout(
      () => {
        if (fallback || !allowPreview) onFailure(index)
        else setPreview('slow')
      },
      fallback ? 3000 : 6000
    )
    return () => window.clearTimeout(timer)
  }, [allowPreview, fallback, index, loaded, onFailure])

  useEffect(() => {
    // 超时只展示占位，继续等待同一个请求。只有真实失败才重新请求一次。
    if (preview !== 'error' || retry || !loaded || !props.enhance) return
    const timer = window.setTimeout(() => setRetry(true), 1500)
    return () => window.clearTimeout(timer)
  }, [preview, retry, loaded, props.enhance])

  const [left, right] = scene.eyes
  const [cropX, cropY, cropWidth] = scene.thumbCrop
  const focus = (left[0] + right[0]) / 2
  const eyeLine = (left[1] + right[1]) / 2

  async function reveal(image: HTMLImageElement) {
    try {
      if (image.decode) await image.decode()
    } catch {
      if (image.isConnected) failed()
      return
    }
    if (!image.isConnected) return
    // decode 期间也可能超时，按此刻的占位状态恢复，避免闭包保留旧值。
    setPreview((current) => (current ? 'restored' : null))
    onReady(index, false)
  }

  return (
    <div
      className='fy-scene'
      data-ready={loaded}
      data-pending={pending}
      data-outgoing={outgoing}
      data-intro={intro}
      data-character={scene.id}
      onAnimationEnd={(event) => {
        if (outgoing && event.target === event.currentTarget) onFinish()
      }}
      style={
        {
          '--eye-line': `${(eyeLine / 941) * 100}%`,
          '--focus': `${(focus / 1672) * 100}%`,
        } as CSSProperties
      }
    >
      <div className='fy-art'>
        <div className='fy-camera'>
          {preview && (
            <img
              key='preview'
              className='fy-preview'
              style={{
                left: `${(cropX / 1672) * 100}%`,
                top: `${(cropY / 941) * 100}%`,
                width: `${(cropWidth / 1672) * 100}%`,
              }}
              src={scene.thumb}
              alt=''
              draggable={false}
              onLoad={() => {
                // 轮播有已解码的上一帧时，不用缩略图替换它。
                if (fallback && !pending) onReady(index, true)
              }}
              onError={() => {
                if (fallback) onFailure(index)
              }}
            />
          )}
          <img
            key={retry ? 'retry' : 'original'}
            ref={original}
            className='fy-ink'
            data-waiting={fallback}
            fetchPriority='high'
            draggable={false}
            src={scene.src}
            alt=''
            onLoad={(event) => void reveal(event.currentTarget)}
            onError={failed}
          />
          <Detail
            sources={scene}
            wallpaper={props.wallpaper}
            original={original}
            enabled={props.enhance && loaded && !fallback}
          />
          {intro && <Drawing scene={scene} onFinish={onFinish} />}
          {loaded &&
            !intro &&
            !fallback &&
            !pending &&
            !outgoing &&
            playing && <Atmosphere scene={scene} />}
        </div>
      </div>
    </div>
  )
}
