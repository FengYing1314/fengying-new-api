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
import { ArrowDown, ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { getGroupGuide } from '@/features/keys/lib/vendor-groups'
import type { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import { useStatus } from '@/hooks/use-status'
import { formatGroupRate } from '@/lib/currency'

import { formats, type Protocol } from './types'

export function QuickStart({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation()
  const { status } = useStatus()
  return (
    <section id='start' tabIndex={-1} aria-labelledby='start-title'>
      <h2 id='start-title'>{t('Quick start')}</h2>
      <ol className='fy-steps'>
        <li>
          <div>
            {signedIn ? (
              <Link to='/dashboard/$section' params={{ section: 'overview' }}>
                {t('Overview')} <ArrowUpRight />
              </Link>
            ) : (
              <>
                {status &&
                  !status.self_use_mode_enabled &&
                  status?.register_enabled !== false && (
                    <Link to='/sign-up'>{t('Sign up')}</Link>
                  )}
                <Link to='/sign-in' search={{ redirect: '/about#start' }}>
                  {t('Sign in')} <ArrowUpRight />
                </Link>
              </>
            )}
          </div>
          <p>
            {!signedIn && status?.github_oauth && status?.linuxdo_oauth
              ? t(
                  'Use GitHub or Linux DO to sign in. Always use the same account.'
                )
              : t(
                  'Use the same account for your balance, keys and usage records.'
                )}
          </p>
        </li>
        <li>
          <Link to='/wallet'>
            {t('Wallet')} <ArrowUpRight />
          </Link>
          <p>
            {t(
              'To claim $0.30, find the official QQ group in Notifications, join and contact an admin. Or top up in Wallet.'
            )}
          </p>
        </li>
        <li>
          <Link to='/keys'>
            {t('Create API Key')} <ArrowUpRight />
          </Link>
          <p>
            {t(
              'Name your key, keep the group on auto and save. Copy the key to your client.'
            )}
          </p>
        </li>
        <li>
          <a href='#clients'>
            {t('Client settings')} <ArrowDown />
          </a>
          <p>
            {t(
              'Enter your key, the exact model ID and the base URL for your request format.'
            )}
          </p>
        </li>
      </ol>
    </section>
  )
}

type Catalog = Pick<
  ReturnType<typeof usePricingData>,
  'models' | 'groupRatio' | 'autoGroups' | 'usableGroup' | 'error' | 'isLoading'
>

// 快捷项只定位到目录里的具体请求名，分组、协议与倍率均取自这一行。
const examples = [
  ['Codex', /^gpt-6\.3-astra$/i],
  ['DeepSeek', /^deepseek-v4\.1-flash-1214$/i],
  ['Claude', /claude(?!.*fable)/i],
  ['Fable', /fable/i],
  ['MiMo', /mimo/i],
  ['Qwen', /qwen/i],
  ['Gemini', /gemini/i],
  ['Grok 4.7', /^grok-4\.7$/i],
] as const

export function GroupFinder({
  catalog,
  choice,
  onChoice,
  onProtocol,
}: {
  catalog: Catalog
  choice: string | null
  onChoice: (id: string | null) => void
  onProtocol: (protocol: Protocol) => void
}) {
  const { t } = useTranslation()
  const { models, autoGroups, groupRatio, usableGroup, isLoading, error } =
    catalog
  const shortcuts = examples.flatMap(([label, pattern]) => {
    const model = models.find(
      (item) =>
        pattern.test(item.model_name) &&
        (label !== 'Codex' ||
          item.supported_endpoint_types?.includes('openai-response'))
    )
    return model ? [{ label, id: model.model_name }] : []
  })
  const model =
    models.find((item) => item.model_name === (choice ?? shortcuts[0]?.id)) ??
    models[0]
  const id = model?.model_name
  const available = new Set(Object.keys(usableGroup))
  const allowed = (group: string) => available.has(group)
  const groups = (model?.enable_groups ?? []).filter(
    (group) =>
      group !== 'auto' && allowed(group) && Number.isFinite(groupRatio[group])
  )
  const order = allowed('auto')
    ? autoGroups.filter((group) => groups.includes(group))
    : []
  const guide = getGroupGuide(
    t,
    [
      { value: 'auto' },
      ...groups.map((value) => ({
        value,
        ratio: groupRatio[value],
        models: new Set([id]),
      })),
    ],
    order,
    id ?? ''
  )
  return (
    <section id='choose' tabIndex={-1} aria-labelledby='choose-title'>
      <h2 id='choose-title'>{t('Choose a group')}</h2>
      <p>
        {t(
          'Choose the model yourself. With auto, the first matching group in the order below takes priority, even if another costs less. A custom key order replaces this list.'
        )}
      </p>
      {isLoading && <p>{t('Loading...')}</p>}
      {!isLoading && (error || !model) && (
        <Link className='underline' to='/pricing'>
          {t('Model Square')}
        </Link>
      )}
      {!error && model && (
        <div className='fy-finder'>
          <div className='fy-presets'>
            {shortcuts.map(({ label, id: target }) => (
              <Button
                key={label}
                variant='ghost'
                size='sm'
                aria-pressed={id === target}
                onClick={() => onChoice(target)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className='fy-model-picker'>
            <Combobox
              options={models.map(({ model_name }) => ({
                label: model_name,
                value: model_name,
              }))}
              value={id}
              onValueChange={onChoice}
              aria-label={t('Search models')}
              searchPlaceholder={t('Search model name...')}
              openOnFocus
            />
            <CopyButton value={id} tooltip={t('Copy model name')} />
            <Link to='/pricing/$modelId' params={{ modelId: id }}>
              {t('Model details')} <ArrowUpRight />
            </Link>
          </div>
          <dl aria-live='polite'>
            <div>
              <dt>{t('Request format')}</dt>
              <dd>
                {model.supported_endpoint_types?.map((type) => {
                  if (!Object.hasOwn(formats, type)) {
                    return <span key={type}>{type}</span>
                  }
                  const format = type as Protocol
                  return (
                    <a
                      key={type}
                      href='#clients'
                      onClick={() => {
                        onChoice(id)
                        onProtocol(format)
                      }}
                    >
                      {formats[format]} <ArrowDown />
                    </a>
                  )
                })}
                {!model.supported_endpoint_types?.length && (
                  <Link to='/pricing'>{t('Model Square')}</Link>
                )}
              </dd>
            </div>
            <div>
              <dt>{t('Auto group order')}</dt>
              <dd>
                {order.length ? (
                  <strong>{order.join(' → ')}</strong>
                ) : (
                  t(
                    'No default match. Check the model ID or pick a group manually.'
                  )
                )}
              </dd>
            </div>
            <div>
              <dt>{t('Pick manually')}</dt>
              <dd>
                {groups.map((name) => (
                  <span key={name}>
                    {name} <b>{formatGroupRate(groupRatio[name])}</b>{' '}
                    <small>{guide?.labels.get(name)}</small>
                  </span>
                ))}
                {!groups.length && t('No matches found')}
              </dd>
            </div>
          </dl>
          <p className='fy-advice'>
            {id === 'gpt-6.3-astra' &&
              model.supported_endpoint_types?.includes('openai-response') &&
              t('For coding in Codex, choose OpenAI Responses.')}
            {groups.includes('GPT极速') && !order.includes('GPT极速') && (
              <>
                {' '}
                {t(
                  'Only select {{group}} manually if you need that route. Check its price first.',
                  { group: 'GPT极速' }
                )}
              </>
            )}
            {id === 'deepseek-v4.1-flash-1214' &&
              groups.includes('国模特价') &&
              groupRatio['国模特价'] < groupRatio[order[0]] &&
              t(
                'For bulk text, selecting {{group}} for this model costs less than the first default route.',
                { group: '国模特价' }
              )}
          </p>
        </div>
      )}
      <p className='fy-api-note'>
        {t(
          'For batch jobs, compare multipliers for the same model. A fixed group never retries in other groups. The multiplier scales the base price and is not a unit price.'
        )}
      </p>
    </section>
  )
}
