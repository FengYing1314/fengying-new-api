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
  Braces,
  Image,
  MessagesSquare,
  Terminal,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { address } from '@/features/home/fengying/access'
import type { usePricingData } from '@/features/pricing/hooks/use-pricing-data'

import { formats, type Protocol } from './types'

const origin = new URL(address).origin
const placeholder = '<MODEL_ID>'
const messages = [{ role: 'user', content: 'Hello!' }]
const wire = 'wire_api = "responses"'
const types = Object.keys(formats) as Protocol[]

function Setting(props: {
  label: string
  value: string
  copy: string
  method?: string
}) {
  return (
    <div className='fy-setting'>
      <dt>{props.label}</dt>
      <dd>
        <CopyButton
          className='fy-copy'
          value={props.value}
          aria-label={props.copy}
        >
          <code>
            {props.method && <b>{props.method} </b>}
            {props.value}
          </code>
        </CopyButton>
      </dd>
    </div>
  )
}

function Configuration(props: {
  type: Protocol
  path: string
  matched: boolean
  body: { model: string }
  hint: string
}) {
  const { t } = useTranslation()
  const anthropic = props.type === 'anthropic'
  const headers = anthropic
    ? 'x-api-key: <API_KEY>\nanthropic-version: 2023-06-01'
    : 'Authorization: Bearer <API_KEY>'
  const json = JSON.stringify(props.body, null, 2)
  return (
    <>
      <div className='fy-purpose'>
        <p>{props.hint}</p>
        {props.matched && (
          <Link to='/pricing' search={{ endpointType: props.type }}>
            {t('View matching models')} <ArrowUpRight />
          </Link>
        )}
      </div>
      <dl>
        <Setting
          label='Base URL'
          value={anthropic ? origin : address}
          copy={t('Copy API URL')}
        />
        <Setting
          label={t('Request URL')}
          value={origin + props.path}
          copy={t('Copy request URL')}
          method='POST'
        />
        <Setting
          label={t('Authentication')}
          value={headers}
          copy={t('Copy authentication headers')}
        />
        {props.type === 'openai-response' && (
          <Setting label='Codex' value={wire} copy={t('Copy code')} />
        )}
      </dl>
      <Accordion>
        <AccordionItem>
          <AccordionTrigger>
            <span>
              {t('Example request body')}{' '}
              <small>{Object.keys(props.body).join(' · ')}</small>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className='fy-example'>
              <div>
                <code>Content-Type: application/json</code>
                <CopyButton value={json} aria-label={t('Copy request body')} />
              </div>
              <pre>
                <code>{json}</code>
              </pre>
            </div>
            <p>
              {props.body.model === placeholder
                ? t(
                    'Replace <MODEL_ID> with the exact ID from the catalog. Set <API_KEY> in your client only.'
                  )
                : t(
                    'The selected model ID is filled in. Set <API_KEY> in your client only.'
                  )}
            </p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </>
  )
}

export function Clients({
  models,
  error,
  choice,
  protocol,
  onProtocol,
}: Pick<ReturnType<typeof usePricingData>, 'models' | 'error'> & {
  choice: string | null
  protocol: Protocol
  onProtocol: (protocol: Protocol) => void
}) {
  const { t } = useTranslation()
  const selected = !error && models.find((item) => item.model_name === choice)
  const protocols = {
    'openai-response': {
      icon: Terminal,
      title: 'Codex',
      path: '/v1/responses',
      body: { input: 'Hello!' },
      hint: t(
        'For Codex, set base_url to the address below and wire_api to responses.'
      ),
    },
    openai: {
      icon: MessagesSquare,
      title: t('General chat'),
      path: '/v1/chat/completions',
      body: { messages },
      hint: t(
        'For chat clients, send the conversation in messages. Include /v1 only once.'
      ),
    },
    anthropic: {
      icon: Braces,
      title: 'Claude',
      path: '/v1/messages',
      body: { max_tokens: 256, messages },
      hint: t(
        'The Anthropic SDK adds /v1/messages to the site root. Set the output limit in max_tokens.'
      ),
    },
    'image-generation': {
      icon: Image,
      title: t('Generate images'),
      path: '/v1/images/generations',
      body: { prompt: t('A crystal maple leaf under a starry sky') },
      hint: t(
        'Describe the image in prompt. Check the model’s supported sizes and options.'
      ),
    },
  }
  return (
    <section id='clients' tabIndex={-1} aria-labelledby='clients-title'>
      <div className='fy-section-title'>
        <h2 id='clients-title'>{t('Integration guide')}</h2>
      </div>
      <Tabs
        value={protocol}
        onValueChange={(next) => onProtocol(next as Protocol)}
      >
        <TabsList variant='line' aria-label={t('Request format')}>
          {types.map((type) => {
            const entry = protocols[type]
            return (
              <TabsTrigger value={type} key={type}>
                <entry.icon aria-hidden='true' />
                <span>
                  {entry.title}
                  <small>{formats[type]}</small>
                </span>
              </TabsTrigger>
            )
          })}
        </TabsList>
        {types.map((type) => {
          const entry = protocols[type]
          return (
            <TabsContent value={type} key={type}>
              <Configuration
                type={type}
                path={entry.path}
                body={{
                  model:
                    selected &&
                    selected.supported_endpoint_types?.includes(type)
                      ? selected.model_name
                      : placeholder,
                  ...entry.body,
                }}
                hint={entry.hint}
                matched={
                  !error &&
                  models.some((item) =>
                    item.supported_endpoint_types?.includes(type)
                  )
                }
              />
            </TabsContent>
          )
        })}
      </Tabs>
    </section>
  )
}

export function Reference() {
  const { t } = useTranslation()
  const rows = [
    [t('Models'), 'GET', '/v1/models'],
    ['Gemini', 'POST', '/v1beta/models/{model}:generateContent'],
    [
      t('Gemini streaming'),
      'POST',
      '/v1beta/models/{model}:streamGenerateContent?alt=sse',
    ],
    [t('Embeddings'), 'POST', '/v1/embeddings'],
    [t('Rerank'), 'POST', '/v1/rerank'],
    [t('Speech synthesis'), 'POST', '/v1/audio/speech'],
    [t('Transcription'), 'POST', '/v1/audio/transcriptions'],
    [`${t('Realtime audio')} · WebSocket`, 'WSS', '/v1/realtime?model={model}'],
  ]
  return (
    <section id='endpoints' tabIndex={-1} aria-labelledby='endpoints-title'>
      <h2 id='endpoints-title'>{t('More endpoints')}</h2>
      <p>
        {t(
          'These are New API gateway formats. Check the catalog for the endpoints and groups available for each model.'
        )}
      </p>
      <dl className='fy-reference'>
        {rows.map(([title, method, path]) => (
          <div key={path}>
            <dt>{title}</dt>
            <dd>
              <b>{method}</b> <code>{path}</code>
            </dd>
          </div>
        ))}
      </dl>
      <p className='fy-api-note'>
        {t(
          'For native Gemini requests, use the model ID in the path and send this header.'
        )}{' '}
        <code>x-goog-api-key: &lt;API_KEY&gt;</code>
      </p>
    </section>
  )
}
