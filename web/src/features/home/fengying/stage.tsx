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
import { Link } from '@tanstack/react-router'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Pause,
  Play,
} from 'lucide-react'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { Button, buttonVariants } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks/use-media-query'
import { getLobeIcon } from '@/lib/lobe-icon'

import { Access, SectionJump } from './access'
import { Scene } from './scene'
import { cast } from './themes'
import { useStage } from './use-stage'

const total = cast.length
const ordinal = (number: number) => String(number).padStart(2, '0')

// 光轨跟随标题的实际字宽。常驻细线和切换时的亮芒共用一条曲线。
const arc = 'M1 96C72 19 243 19 360 21Q449 24 499 1'

function TitleArc() {
  return (
    <svg
      aria-hidden='true'
      className='fy-arc'
      viewBox='0 0 500 100'
      preserveAspectRatio='none'
      fill='none'
      stroke='currentColor'
    >
      <path d='M30 77C135 2 302 38 412 20' opacity='.32' />
      <path d={arc} strokeWidth='1.3' />
      <path className='fy-arc-sweep' d={arc} pathLength='1' />
      <path
        className='fy-arc-glint'
        stroke='none'
        fill='white'
        d='M416 20Q451 16 451 6Q453 16 479 10Q452 16 454 25Q452 15 416 20'
      />
    </svg>
  )
}

export function ModelStage(props: { children?: ReactNode }) {
  const { t } = useTranslation()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [paused, setPaused] = useState(false)
  const [wallpaper, setWallpaper] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const stage = useRef<HTMLElement>(null)
  const {
    active,
    missing,
    entry,
    loaded,
    auto,
    pending,
    previous,
    atHero,
    visible,
    atAccess,
    playing,
    select,
    step,
    ready,
    failed,
    finish,
    cycle,
    advance,
  } = useStage(stage, paused || reduced, wallpaper)
  const scene = cast[active]
  const descriptions = {
    claude: t('Take time with a long letter. Keep your own voice.'),
    deepseek: t('Group similar questions. Find the recurring clues.'),
    chatgpt: t('Paste an error. Let’s get the code running.'),
    gemini: t('Listen for the story beyond the frame.'),
    glm: t('One meeting. Clear decisions and next steps.'),
    qwen: t('Two languages. The same shade of meaning.'),
    grok: t('Change sides. Does the argument still hold?'),
  }

  const navigate = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return
    }
    if (
      event.target !== document.body &&
      !(event.target instanceof Node && stage.current?.contains(event.target))
    ) {
      return
    }
    if (event.key === 'Escape') setWallpaper(false)
    const globalFocus =
      event.target === document.body || event.target === stage.current
    if (globalFocus && !atHero) return
    if (event.key === 'ArrowLeft') step(-1)
    if (event.key === 'ArrowRight') step(1)
  })
  useEffect(() => {
    window.addEventListener('keydown', navigate)
    return () => {
      window.removeEventListener('keydown', navigate)
    }
  }, [])

  return (
    <>
      <main
        id='fy-stage'
        tabIndex={-1}
        ref={stage}
        className='fy-stage'
        data-wallpaper={wallpaper}
        data-playing={playing}
        data-missing={missing}
        data-intro={entry !== null}
        data-intro-mode={entry ?? undefined}
        data-loading={pending !== null}
        data-still={paused || reduced}
        style={
          { '--accent': scene.accent, '--ink': scene.ink } as CSSProperties
        }
        onPointerMove={(event) => {
          if (!playing || event.pointerType !== 'mouse') return
          const style = event.currentTarget.style
          style.setProperty(
            '--drift-x',
            `${(event.clientX / window.innerWidth - 0.5) * 14}px`
          )
          style.setProperty(
            '--drift-y',
            `${(event.clientY / window.innerHeight - 0.5) * 9}px`
          )
        }}
        onTouchStart={(event) => {
          const point = event.touches[0]
          touch.current =
            event.touches.length === 1
              ? { x: point.clientX, y: point.clientY }
              : null
        }}
        onTouchCancel={() => {
          touch.current = null
        }}
        onTouchEnd={(event) => {
          const start = touch.current
          touch.current = null
          if (!start) return
          const dx = event.changedTouches[0].clientX - start.x
          const dy = event.changedTouches[0].clientY - start.y
          if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            step(dx < 0 ? 1 : -1)
          }
        }}
      >
        <div className='fy-film' aria-hidden='true'>
          {[previous, missing ? null : active, pending].map((index) =>
            index === null ? null : (
              <Scene
                key={cast[index].id}
                index={index}
                loaded={previous === index || (active === index && loaded)}
                intro={entry !== null && active === index}
                allowPreview={pending !== index || auto === 'advance'}
                enhance={visible && pending === null && active === index}
                wallpaper={wallpaper}
                playing={playing}
                pending={pending === index}
                outgoing={previous === index}
                onReady={ready}
                onFailure={failed}
                onFinish={() => finish(index)}
              />
            )
          )}
        </div>
        <div className='fy-vignette' aria-hidden='true' />
        <div className='fy-story'>
          <div
            key={scene.id}
            className='fy-type'
            aria-live={playing ? 'off' : 'polite'}
            aria-atomic='true'
          >
            <div className='fy-maker' data-maker={scene.maker}>
              <span className='fy-mark' aria-hidden='true'>
                {getLobeIcon(scene.icon, 24)}
              </span>
              {scene.maker}
              <span className='fy-rule' aria-hidden='true' />
            </div>
            <h1
              aria-label={scene.name}
              className={scene.name.length > 7 ? 'fy-long' : ''}
            >
              <TitleArc />
              <span className='fy-title-base' aria-hidden='true'>
                {scene.name}
              </span>
              <span className='fy-title-etch' aria-hidden='true'>
                {scene.name}
              </span>
              <span className='fy-title-fill' aria-hidden='true'>
                {scene.name}
              </span>
            </h1>
            <p>
              {Object.entries(descriptions).map(([id, description]) => (
                <span key={id} aria-hidden={id !== scene.id}>
                  {description}
                </span>
              ))}
            </p>
          </div>
          <div className='fy-actions'>
            <Link
              className={buttonVariants({ className: 'fy-primary' })}
              to='/pricing'
            >
              {t('View models and pricing')} <ArrowUpRight />
            </Link>
            <Link
              className={buttonVariants({
                variant: 'ghost',
                className: 'fy-secondary',
              })}
              to='/about'
            >
              {t('Integration guide')} <ArrowUpRight />
            </Link>
          </div>
        </div>

        <div className='fy-deck'>
          <div className='fy-playback'>
            {!reduced && (
              <Button
                className='fy-icon'
                variant='ghost'
                size='icon'
                aria-label={paused ? t('Play animation') : t('Pause animation')}
                onClick={() => setPaused(!paused)}
              >
                {paused ? <Play /> : <Pause />}
              </Button>
            )}
            <span>{ordinal(active + 1)}</span>
            <span className='fy-track' aria-hidden='true'>
              <i key={cycle} onAnimationEnd={advance} />
            </span>
            <span>{ordinal(total)}</span>
          </div>
          <div className='fy-cast' role='group' aria-label={t('Models')}>
            <Button
              variant='ghost'
              size='icon'
              className='fy-arrow'
              aria-label={t('Previous model')}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            {cast.map((item, index) => (
              <Button
                key={item.id}
                variant='ghost'
                className='fy-character'
                aria-label={item.name}
                aria-pressed={active === index}
                onClick={() => select(index)}
              >
                <span className='fy-portrait'>
                  <img
                    src={item.thumb}
                    alt=''
                    draggable={false}
                    width={252}
                    height={198}
                  />
                </span>
                <span>{item.name}</span>
              </Button>
            ))}
            <Button
              variant='ghost'
              size='icon'
              className='fy-arrow'
              aria-label={t('Next model')}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
            <span className='fy-current' aria-hidden='true'>
              {scene.name}
              <small>
                {ordinal(active + 1)} / {ordinal(total)}
              </small>
            </span>
          </div>
          <Button
            className='fy-focus'
            variant='ghost'
            aria-label={
              wallpaper ? t('Exit wallpaper mode') : t('Wallpaper mode')
            }
            onClick={() => setWallpaper(!wallpaper)}
          >
            {wallpaper ? <Minimize /> : <Maximize />}
            <span>
              {wallpaper ? t('Exit wallpaper mode') : t('Wallpaper mode')}
            </span>
          </Button>
          <SectionJump target='fy-access' />
        </div>
      </main>
      <div className='fy-lower'>
        <Access
          scene={scene}
          visible={atAccess && !wallpaper}
          still={paused || reduced}
        />
        {props.children}
      </div>
    </>
  )
}
