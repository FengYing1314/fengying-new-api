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
  BookOpen,
  KeyRound,
  Route,
  ListOrdered,
  Layers3,
  Network,
  CircleHelp,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { PublicLayout } from '@/components/layout'
import { Footer } from '@/components/layout/components/footer'
import { RichContent } from '@/components/rich-content'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button, buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Maple, siteName } from '@/features/home/fengying/brand'
import { guideLinks } from '@/features/home/fengying/opening'
import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import { isHttpUrl, isLikelyHtml } from '@/lib/content-format'
import { hasSameMiMoRate, resolveModelProvider } from '@/lib/model-provider'
import { useAuthStore } from '@/stores/auth-store'

import leaf from './about.webp'
import { GroupFinder, QuickStart } from './getting-started'
import { Clients, Reference } from './protocols'
import { PublishedGuide } from './published-guide'
import type { Protocol } from './types'

import '@/features/home/fengying/home.css'
import './fengying.css'

type AboutProps = {
  content: string
  loading: boolean
  error: boolean
  retry: () => void
}

function GuideContent(props: AboutProps) {
  const { t } = useTranslation()
  if (props.loading) {
    return (
      <div aria-busy='true'>
        <Skeleton className='mb-4 h-10 w-2/3' />
        <Skeleton className='h-32 w-full' />
      </div>
    )
  }
  if (!props.content) {
    if (props.error) {
      return (
        <div role='alert'>
          {t('Unable to load the guide.')}{' '}
          <Button variant='outline' onClick={props.retry}>
            {t('Retry')}
          </Button>
        </div>
      )
    }
    return <p>{t('No data')}</p>
  }
  if (isHttpUrl(props.content)) {
    return (
      <iframe
        src={props.content}
        title={t('About')}
        sandbox='allow-forms allow-popups allow-popups-to-escape-sandbox allow-scripts'
        referrerPolicy='no-referrer'
      />
    )
  }
  if (isLikelyHtml(props.content)) {
    return <PublishedGuide key={props.content} content={props.content} />
  }
  return (
    <RichContent
      content={props.content}
      mode='markdown'
      className='prose-invert max-w-none'
    />
  )
}

function Questions({ sameRate }: { sameRate: boolean }) {
  const { t } = useTranslation()
  const questions: [string, string, React.ReactNode?][] = [
    [
      t('How do I create my first key?'),
      t(
        'In API Keys, choose Create API Key and enter a name. Provider only filters the list. Leave it on All and keep auto without adding groups. Save changes, then use Copy API key. Never share it.'
      ),
    ],
    [
      t('Should the base URL include /v1?'),
      t(
        'Use /v1 for OpenAI-compatible clients unless they add it automatically. For the Anthropic SDK, use the site root.'
      ),
    ],
    [
      t('Why is a model not found?'),
      t(
        'Copy the exact model ID. Check that your key allows its group and that the model supports the selected request format.'
      ),
    ],
    [
      t('Which group should I choose?'),
      [
        t(
          'Start with auto for everyday use. To save on a specific model, compare rates for its exact ID and select a lower-priced group. A fixed group will not retry elsewhere. If it is unavailable, try a higher-priced alternative.'
        ),
        sameRate &&
          t('For MiMo, choose auto or MiMo. Both cost the same as {{group}}.', {
            group: '国模特价',
          }),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      t('Can I keep using my existing key?'),
      t(
        'Check the group and model permissions of your key before switching clients. See the group notes above for any changes.'
      ),
    ],
    [
      t('Why was my request rejected?'),
      t(
        'Check the key and authentication header first, then the balance, key limit and model permissions. For a missing endpoint, check the path and request format.'
      ),
    ],
    [
      t('Where can I check the final cost?'),
      t(
        'Compare prices for the same model and group in the catalog. In Common Logs, find the request by time and model to check the actual group, usage and charge.'
      ),
      <Link
        key='common-logs'
        className='underline'
        to='/usage-logs/$section'
        params={{ section: 'common' }}
      >
        {t('Common Logs')}
      </Link>,
    ],
  ]
  return (
    <section id='faq' tabIndex={-1} aria-labelledby='faq-title'>
      <h2 id='faq-title'>{t('FAQ')}</h2>
      <Accordion>
        {questions.map(([question, answer, link]) => (
          <AccordionItem key={question}>
            <AccordionTrigger>{question}</AccordionTrigger>
            <AccordionContent>
              {answer} {link}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}

export function FengyingAbout(props: AboutProps) {
  const { t } = useTranslation()
  const catalog = usePricingData()
  const { models, error, autoGroups, groupRatio } = catalog
  const [choice, setChoice] = useState<string | null>(null)
  const [protocol, setProtocol] = useState<Protocol>('openai-response')
  const mimo = models.filter(
    (model) => resolveModelProvider(model.model_name)?.name === 'MiMo'
  )
  const sameRate =
    !error &&
    mimo.length > 0 &&
    mimo.every((model) =>
      hasSameMiMoRate(
        model.model_name,
        model.enable_groups ?? [],
        autoGroups,
        (name) => groupRatio[name]
      )
    )
  const signedIn = useAuthStore((state) => !!state.auth.user)
  // 目录与价表加载后，校正下方深链的位置。
  const waitForGuide = props.loading && window.location.hash === '#faq'
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (
      waitForGuide ||
      !['start', 'choose', 'clients', 'endpoints', 'groups', 'faq'].includes(id)
    ) {
      return
    }
    const section = document.querySelector<HTMLElement>(`#${id}`)
    section?.focus({ preventScroll: true })
    section?.scrollIntoView({ block: 'start' })
  }, [waitForGuide, catalog.isLoading])
  return (
    <div className='fy-home fy-doc' data-scrolled=''>
      <PublicLayout
        showMainContainer={false}
        logo={<Maple />}
        siteName={siteName}
        headerProps={{ showSystemUpdate: false, mapNavLinks: guideLinks }}
      >
        <main>
          <section className='fy-cover' aria-labelledby='about-title'>
            <img
              alt=''
              src={leaf}
              width={2508}
              height={1412}
              fetchPriority='high'
            />
            <div>
              <h1 id='about-title'>
                {t('About {{site}}', { site: siteName })}
              </h1>
              <p>
                {t(
                  'Use one site key for multiple models. Choose a request format the model supports and pay by usage.'
                )}
              </p>
              <div className='fy-actions'>
                <Link
                  className={buttonVariants({ className: 'fy-primary' })}
                  to='/keys'
                >
                  <KeyRound /> {signedIn ? t('Manage Keys') : t('Get API key')}
                </Link>
                <Link
                  className={buttonVariants({
                    variant: 'ghost',
                    className: 'fy-secondary',
                  })}
                  to='/pricing'
                >
                  {t('View models')} <ArrowUpRight />
                </Link>
              </div>
            </div>
          </section>
          <div className='fy-manual'>
            <nav aria-label={t('About')}>
              <a href='#start'>
                <ListOrdered />
                {t('Quick start')}
              </a>
              <a href='#choose'>
                <Route />
                {t('Choose a group')}
              </a>
              <a href='#clients'>
                <BookOpen />
                {t('Integration guide')}
              </a>
              <a href='#endpoints'>
                <Network />
                {t('More endpoints')}
              </a>
              <a href='#groups'>
                <Layers3 />
                {t('Groups and pricing')}
              </a>
              <a href='#faq'>
                <CircleHelp />
                {t('FAQ')}
              </a>
            </nav>
            <div>
              <QuickStart signedIn={signedIn} />
              <GroupFinder
                catalog={catalog}
                choice={choice}
                onChoice={setChoice}
                onProtocol={setProtocol}
              />
              <Clients
                choice={choice}
                models={models}
                error={error}
                protocol={protocol}
                onProtocol={setProtocol}
              />
              <Reference />
              <section id='groups' tabIndex={-1} aria-labelledby='groups-title'>
                <h2 id='groups-title'>{t('Groups and pricing')}</h2>
                <p>
                  {t(
                    'Multiply the USD base price by the group multiplier. Automatic routing uses the exact multiplier of the group that handles the request.'
                  )}{' '}
                  <Link to='/pricing' className='underline underline-offset-4'>
                    {t('Model Square')}
                  </Link>
                </p>
                <GuideContent {...props} />
              </section>
              <Questions sameRate={sameRate} />
              <div className='fy-project'>
                <a
                  className='fy-source'
                  href='/source'
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  {t('Site source code')} <ArrowUpRight />
                </a>
                <a
                  href='https://github.com/QuantumNous/new-api'
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  {t('New API')} <ArrowUpRight />
                </a>
                <a
                  href='https://github.com/QuantumNous/new-api/blob/main/LICENSE'
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  {t('AGPL v3.0 License')} <ArrowUpRight />
                </a>
              </div>
            </div>
          </div>
        </main>
        <Footer
          className='fy-footer'
          columns={[]}
          brand={{ name: siteName, logo: <Maple /> }}
        />
      </PublicLayout>
    </div>
  )
}
