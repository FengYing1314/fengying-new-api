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
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  Sparkle,
  Wallet,
} from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button, buttonVariants } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks/use-media-query'
import { getLobeIcon } from '@/lib/lobe-icon'
import { useAuthStore } from '@/stores/auth-store'

import { siteName } from './brand'
import type { Character } from './themes'

export const address = 'https://api.fengying.xin/v1'

export function Endpoint() {
  const { t } = useTranslation()
  return (
    <CopyButton
      className='fy-endpoint'
      size='sm'
      value={address}
      aria-label={t('Copy API URL')}
    >
      <span>{address}</span>
    </CopyButton>
  )
}

export function SectionJump(props: { target: 'fy-access' | 'fy-stage' }) {
  const { t } = useTranslation()
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const down = props.target === 'fy-access'
  const label = down ? t('Get started') : t('Back to Home')
  return (
    <Button
      variant='ghost'
      className={down ? 'fy-down' : 'fy-up'}
      aria-controls={props.target}
      aria-label={label}
      title={label}
      onClick={() => {
        const section = document.querySelector<HTMLElement>(`#${props.target}`)
        if (!section) return
        section.focus({ preventScroll: true })
        section.scrollIntoView({
          block: 'start',
          behavior: reduced ? 'instant' : 'smooth',
        })
      }}
    >
      {down ? <ChevronDown /> : <ArrowUp />}
    </Button>
  )
}

function Backdrop(props: {
  scene: Character
  visible: boolean
  still: boolean
}) {
  const [load, setLoad] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!props.visible || load) return
    const timer = window.setTimeout(() => setLoad(true), 100)
    return () => window.clearTimeout(timer)
  }, [props.visible, load])
  return (
    <div
      className='fy-planets'
      aria-hidden='true'
      style={
        {
          '--orbit-x': props.scene.anchor[0],
          '--orbit-y': props.scene.anchor[1],
        } as CSSProperties
      }
    >
      <div className='fy-orbit-art' data-ready={ready}>
        {load && (
          <img
            alt=''
            src={props.scene.orbit}
            fetchPriority='low'
            decoding='async'
            draggable={false}
            onLoad={() => setReady(true)}
          />
        )}
        <div
          className='fy-lights'
          data-moving={ready && props.visible && !props.still}
        >
          <Sparkle />
          <Sparkle />
          <Sparkle />
        </div>
      </div>
    </div>
  )
}

export function Access(props: {
  scene: Character
  visible: boolean
  still: boolean
}) {
  const { t } = useTranslation()
  const signedIn = useAuthStore((state) => !!state.auth.user)
  return (
    <section
      id='fy-access'
      className='fy-access'
      aria-labelledby='fy-access-title'
      tabIndex={-1}
    >
      <Backdrop
        key={props.scene.id}
        scene={props.scene}
        visible={props.visible}
        still={props.still}
      />
      <canvas className='fy-orbit' aria-hidden='true' />
      <div className='fy-connect'>
        <div className='fy-access-head'>
          <div className='fy-maker'>
            <span aria-hidden='true' className='fy-mark'>
              {getLobeIcon(props.scene.icon, 24)}
            </span>
            {t('Quick start')}
            <span className='fy-rule' aria-hidden='true' />
          </div>
          <h2 id='fy-access-title'>
            {t('Connect to {{site}}', { site: siteName })}
          </h2>
        </div>
        <Endpoint />
        <div className='fy-shortcuts'>
          <Link
            className={buttonVariants({ className: 'fy-primary' })}
            to='/keys'
          >
            {signedIn ? t('Manage Keys') : t('Sign in to get an API key')}
          </Link>
          <Link
            className={buttonVariants({
              variant: 'ghost',
              className: 'fy-secondary',
            })}
            to='/about'
          >
            {t('View integration guide')} <ArrowUpRight />
          </Link>
        </div>
        <div className='fy-resources'>
          <Link to='/pricing'>{t('Models & pricing')}</Link>
          <Link to='/wallet'>
            <Wallet /> {t('Wallet')}
          </Link>
        </div>
      </div>
      <SectionJump target='fy-stage' />
    </section>
  )
}
