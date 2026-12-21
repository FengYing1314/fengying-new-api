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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useAuthStore } from '@/stores/auth-store'

import { About } from '../index'
import { PublishedGuide } from '../published-guide'

const sample =
  '<main class="fyguide"><h1>接入指南与分组价格</h1><p class="sub">Overview</p><div class="head"><h2>First</h2></div><div class="row labels">Fee</div><div class="row"><a href="/pricing?group=A">Alpha</a><small>2%</small></div><p>Restrictions</p><div class="head"><h2>Second</h2></div><div class="row labels">Fee</div><div class="row">Beta</div><p class="note">Terms</p><div class="foot"><a href="/source/sample.tar.gz">Source</a></div></main>'

let client: QueryClient
const originalURL = location.href
afterEach(() => {
  cleanup()
  client?.clear()
  history.replaceState(null, '', originalURL)
  useAuthStore.getState().auth.reset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function openAbout(content?: string, types: string[] | null = []) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(STATUS_QUERY_KEY, { version: 'v1', docs_link: '/about' })
  client.setQueryData(['notice'], { success: true, data: '' })
  if (types) {
    client.setQueryData(['pricing'], {
      success: true,
      vendors: [],
      data: [{ model_name: 'sample', supported_endpoint_types: types }],
    })
  }
  if (content) {
    client.setQueryData(['about-content'], { success: true, data: content })
  }
  const router = createRouter({
    routeTree: createRootRoute({ component: About }),
    history: createMemoryHistory(),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return userEvent.setup()
}

it('keeps the client anchor and model tools available before the guide loads', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
  history.replaceState(null, '', '/about#clients')
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: '**Updated guide**' },
  })
  const user = openAbout()
  expect(
    await screen.findByRole('heading', { name: 'About 枫莹 API' })
  ).toBeVisible()
  expect(document.querySelector('#clients')).toHaveFocus()
  expect(scroll).toHaveBeenCalledWith({ block: 'start' })
  expect(screen.getByRole('link', { name: 'Get API key' })).toHaveAttribute(
    'href',
    '/keys'
  )
  expect(
    screen.getByRole('button', { name: 'Copy API URL' })
  ).toHaveTextContent('https://api.fengying.xin/v1')
  expect(await screen.findByText('Updated guide')).toBeVisible()
  expect(screen.getByText('wire_api = "responses"')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: /Chat Completions/ }))
  expect(screen.getByText(/Include \/v1 only once/)).toBeVisible()
  await user.click(
    screen.getByRole('button', { name: 'Can I keep using my existing key?' })
  )
  expect(
    await screen.findByText(/before switching clients/)
  ).toBeInTheDocument()
})

it('positions the FAQ deep link after the dynamic price guide settles', async () => {
  history.replaceState(null, '', '/about#faq')
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  vi.spyOn(api, 'get').mockImplementation(async () => {
    await pending
    return { data: { success: true, data: sample } }
  })
  openAbout()
  const faq = await screen.findByRole('region', { name: 'FAQ' })
  expect(faq).not.toHaveFocus()
  finish()
  await screen.findByRole('searchbox')
  expect(faq).toHaveFocus()
})

it('keeps the admin key link and sandboxed remote content without mounting a version trigger', async () => {
  useAuthStore
    .getState()
    .auth.setUser({ id: 1, role: ROLE.ADMIN, username: 'admin' })
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  openAbout('https://example.org/guide')
  const frame = (await screen.findAllByTitle('About')).find(
    (element) => element instanceof HTMLIFrameElement
  )
  expect(frame).toHaveAttribute('src', 'https://example.org/guide')
  expect(frame?.getAttribute('sandbox')).not.toContain('allow-same-origin')
  expect(screen.queryByTitle(/System updates/)).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: 'Manage Keys' })).toHaveAttribute(
    'href',
    '/keys'
  )
  expect(
    screen.getByRole('link', { name: 'AGPL v3.0 License' })
  ).toHaveAttribute(
    'href',
    'https://github.com/QuantumNous/new-api/blob/main/LICENSE'
  )
})

it('opens the site source outside the app while preserving upstream and published links', async () => {
  openAbout(sample)
  const site = await screen.findByRole('link', { name: 'Site source code' })
  expect(site).toHaveAttribute('href', '/source')
  expect(site).toHaveAttribute('target', '_blank')
  expect(site).toHaveAttribute('rel', 'noopener noreferrer')
  expect(site).not.toHaveAttribute('download')
  expect(screen.getAllByRole('link', { name: 'New API' })[0]).toHaveAttribute(
    'href',
    'https://github.com/QuantumNous/new-api'
  )
  const root = document.querySelector('.fy-published')?.shadowRoot
  expect(root?.querySelector('.foot a')).toHaveAttribute(
    'href',
    '/source/sample.tar.gz'
  )
})

it('keeps the latest group terms and source links while filtering isolated rows', async () => {
  const user = userEvent.setup()
  render(
    <StrictMode>
      <PublishedGuide content={sample} />
    </StrictMode>
  )
  const search = screen.getByRole('searchbox')
  const root = document.querySelector('.fy-published')?.shadowRoot
  if (!root) throw new Error('Missing isolated guide')
  const [first, second] = root.querySelectorAll('details')
  expect(first.open).toBe(true)
  expect(second.open).toBe(false)
  expect(first).toHaveTextContent('Restrictions')
  expect(first).toHaveTextContent('2%')
  expect(first.querySelector('a')).toHaveAttribute('href', '/pricing?group=A')
  expect(root.querySelector('h1')).toHaveAttribute('hidden')
  expect(root.querySelector('.sub')).toHaveAttribute('hidden')
  await user.click(
    screen.getByRole('button', { name: 'Pricing and group notes' })
  )
  expect(root.querySelector('.sub')).not.toHaveAttribute('hidden')
  await user.click(screen.getByRole('button', { name: 'Hide group notes' }))
  await user.type(search, 'beta')
  expect(root.querySelector('.sub')).toHaveAttribute('hidden')
  expect(second.querySelector('.note')).toHaveAttribute('hidden')
  expect(second.querySelector('.labels')).not.toHaveAttribute('hidden')
  await user.click(
    screen.getByRole('button', { name: 'Pricing and group notes' })
  )
  expect(second.querySelector('.note')).not.toHaveAttribute('hidden')
  expect(root.querySelector('.sub')).not.toHaveAttribute('hidden')
  expect(first.hidden).toBe(true)
  expect(second.open).toBe(true)
  await user.type(search, 'zzz')
  expect(screen.getByRole('status')).toHaveTextContent('No results found')
  expect(root.querySelector('.foot a')).toHaveAttribute(
    'href',
    '/source/sample.tar.gz'
  )
  await user.clear(search)
  expect(root.querySelector('.sub')).toHaveAttribute('hidden')
  expect(first.hidden).toBe(false)
  expect(second.open).toBe(false)
})

it('matches model IDs across separators before falling back to category names', async () => {
  const user = userEvent.setup()
  const content = `<main class="fyguide">
    <div class="head"><h2>Common and MiMo</h2></div><div class="row labels">Fee</div>
    <div class="row"><span class="model">GPT-6.3 Astra</span><b>0.46</b></div>
    <div class="row"><a>MiMo</a></div>
    <div class="head"><h2>Reserve</h2></div><div class="row labels">Fee</div>
    <div class="row"><span class="model">GPT-6.3 Astra</span></div>
    <div class="row"><span class="model">MiMo V2.6</span></div>
  </main>`
  render(<PublishedGuide content={content} />)
  const search = screen.getByRole('searchbox')
  const root = document.querySelector('.fy-published')?.shadowRoot
  if (!root) throw new Error('Missing isolated guide')
  const matches = () =>
    [
      ...root.querySelectorAll(
        'details:not([hidden]) .row:not(.labels,[hidden])'
      ),
    ].map((row) => row.textContent)
  for (const term of ['gpt-6.3-astra', 'GPT-6.3 Astra', 'GPT_6.3–astra']) {
    await user.clear(search)
    await user.type(search, term)
    expect(matches()).toEqual(['GPT-6.3 Astra0.46', 'GPT-6.3 Astra'])
  }
  await user.clear(search)
  await user.type(search, 'mimo')
  expect(matches()).toEqual(['MiMo', 'MiMo V2.6'])
  await user.clear(search)
  await user.type(search, 'reserve')
  expect(matches()).toEqual(['GPT-6.3 Astra', 'MiMo V2.6'])
})

it('replaces the directory when the backend switches to another HTML format', async () => {
  openAbout(sample)
  await screen.findByRole('searchbox')
  act(() =>
    client.setQueryData(['about-content'], {
      success: true,
      data: '<article>New format<script>alert(1)</script><a href="javascript:alert(1)">Unsafe</a></article>',
    })
  )
  await waitFor(() => expect(screen.queryByRole('searchbox')).toBeNull())
  const root = document.querySelector('.fy-published')?.shadowRoot
  expect(root?.querySelector('article')).toHaveTextContent('New format')
  expect(root?.querySelector('script')).toBeNull()
  expect(root?.querySelector('article a')).not.toHaveAttribute('href')
})

it('can retry a failed guide request without losing the base address', async () => {
  vi.spyOn(api, 'get')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ data: { success: true, data: '**Back online**' } })
  const user = openAbout()
  await user.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Back online')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Copy API URL' })).toBeEnabled()
})

it('copies each format’s base, URL, headers and JSON and links to the matching endpoint', async () => {
  const entries = [
    {
      tab: /OpenAI Responses/,
      type: 'openai-response',
      path: '/v1/responses',
      fields: ['model', 'input'],
    },
    {
      tab: /Chat Completions/,
      type: 'openai',
      path: '/v1/chat/completions',
      fields: ['model', 'messages'],
    },
    {
      tab: /Anthropic Messages/,
      type: 'anthropic',
      path: '/v1/messages',
      fields: ['model', 'max_tokens', 'messages'],
    },
    {
      tab: /Images/,
      type: 'image-generation',
      path: '/v1/images/generations',
      fields: ['model', 'prompt'],
    },
  ]
  const user = openAbout(
    sample,
    entries.map((entry) => entry.type)
  )
  const copy = async (name: string) => {
    await user.click(await screen.findByRole('button', { name }))
    return navigator.clipboard.readText()
  }
  const origin = 'https://api.fengying.xin'
  for (const entry of entries) {
    await user.click(await screen.findByRole('tab', { name: entry.tab }))
    const claude = entry.type === 'anthropic'
    expect(await copy('Copy API URL')).toBe(claude ? origin : `${origin}/v1`)
    expect(await copy('Copy request URL')).toBe(origin + entry.path)
    expect(await copy('Copy authentication headers')).toBe(
      claude
        ? 'x-api-key: <API_KEY>\nanthropic-version: 2023-06-01'
        : 'Authorization: Bearer <API_KEY>'
    )
    if (entry.type === 'openai-response') {
      expect(await copy('Copy code')).toBe('wire_api = "responses"')
    }
    const href = screen
      .getByRole('link', { name: 'View matching models' })
      .getAttribute('href')
    expect(href).toBe(`/pricing?endpointType=${entry.type}`)
    await user.click(
      screen.getByRole('button', { name: /Example request body/ })
    )
    const body = JSON.parse(await copy('Copy request body'))
    expect(Object.keys(body)).toEqual(entry.fields)
    expect(body.model).toBe('<MODEL_ID>')
  }
})

it('does not show a filtered link for an absent protocol and preserves the guide anchors', async () => {
  const user = openAbout(sample, ['anthropic'])
  expect(
    await screen.findByRole('link', { name: 'View models' })
  ).toHaveAttribute('href', '/pricing')
  expect(
    screen.queryByRole('link', { name: 'View matching models' })
  ).toBeNull()
  await user.click(screen.getByRole('tab', { name: /Anthropic Messages/ }))
  expect(
    screen.getByRole('link', { name: 'View matching models' })
  ).toHaveAttribute('href', '/pricing?endpointType=anthropic')
  for (const id of ['clients', 'endpoints', 'groups', 'faq']) {
    expect(document.querySelector(`a[href="#${id}"]`)).toBeInTheDocument()
    expect(document.querySelector(`#${id}`)).toHaveAttribute('tabindex', '-1')
  }
  expect(document.querySelector('a[href="/about#clients"]')).toBeInTheDocument()
  expect(
    screen.getByText('/v1beta/models/{model}:streamGenerateContent?alt=sse')
  ).toBeVisible()
  expect(screen.getByText('/v1/realtime?model={model}')).toBeVisible()
})

it('keeps copy actions and the unfiltered catalog available when pricing fails', async () => {
  const get = vi.spyOn(api, 'get').mockRejectedValue(new Error('offline'))
  const user = openAbout(sample, null)
  await waitFor(() => expect(get).toHaveBeenCalledWith('/api/pricing'))
  await user.click(await screen.findByRole('tab', { name: /Images/ }))
  expect(
    screen.getByRole('button', { name: 'Copy request URL' })
  ).toHaveTextContent('/v1/images/generations')
  expect(
    screen.queryByRole('link', { name: 'View matching models' })
  ).toBeNull()
  expect(screen.getByRole('link', { name: 'View models' })).toHaveAttribute(
    'href',
    '/pricing'
  )
})

it('only recommends MiMo as equal-priced while the catalog supports that claim', async () => {
  const user = openAbout(sample)
  const pricing = {
    success: true,
    vendors: [],
    group_ratio: { MiMo: 0.08, 国模特价: 0.08, backup: 0.16 },
    auto_groups: ['MiMo'],
    data: [
      {
        model_name: 'mimo-v2.6-pro',
        enable_groups: ['MiMo', '国模特价', 'backup'],
      },
    ],
  }
  await user.click(
    await screen.findByRole('button', { name: 'Which group should I choose?' })
  )
  expect(await screen.findByText(/Start with auto/)).toBeVisible()
  expect(screen.queryByText(/For MiMo/)).toBeNull()
  act(() => {
    client.setQueryData(['pricing'], pricing)
  })
  expect(await screen.findByText(/For MiMo, choose auto or MiMo/)).toBeVisible()
  act(() => {
    client.setQueryData(['pricing'], {
      ...pricing,
      auto_groups: ['MiMo', 'backup'],
    })
  })
  await waitFor(() => expect(screen.queryByText(/For MiMo/)).toBeNull())
})

it('links onboarding steps and copies the exact selected model only for compatible formats', async () => {
  const user = openAbout(sample)
  const start = await screen.findByRole('region', { name: 'Quick start' })
  for (const href of ['/wallet', '/keys', '#clients']) {
    expect(start.querySelector(`a[href="${href}"]`)).toBeInTheDocument()
  }
  expect(start).toHaveTextContent('$0.30')
  expect(start).toHaveTextContent(/official QQ group/)
  act(() => {
    client.setQueryData(['pricing'], {
      success: true,
      vendors: [],
      auto_groups: ['GPT', 'Grok', 'DS'],
      group_ratio: { GPT: 0.01, Grok: 0.03, DS: 0.16, 国模特价: 0.08 },
      usable_group: { auto: '', GPT: '', Grok: '', DS: '', 国模特价: '' },
      data: [
        {
          model_name: 'grok-4.7',
          enable_groups: ['Grok'],
          supported_endpoint_types: ['openai'],
        },
        {
          model_name: 'deepseek-v4.1-flash-1214',
          enable_groups: ['国模特价', 'DS'],
          supported_endpoint_types: ['openai'],
        },
      ],
    })
  })
  await user.click(await screen.findByRole('button', { name: 'Grok 4.7' }))
  const finder = screen.getByRole('region', { name: 'Choose a group' })
  expect(finder).toHaveTextContent('Grok 0.03')
  expect(finder).not.toHaveTextContent('GPT')
  await user.click(screen.getByRole('button', { name: 'DeepSeek' }))
  expect(finder).toHaveTextContent('Lower rate')
  expect(finder).toHaveTextContent('First in Auto')
  await user.click(screen.getByRole('button', { name: 'Copy model name' }))
  expect(await navigator.clipboard.readText()).toBe('deepseek-v4.1-flash-1214')
  await user.click(screen.getByRole('link', { name: 'Chat Completions' }))
  expect(screen.getByRole('tab', { name: /Chat Completions/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  for (const [tab, model] of [
    [/Chat Completions/, 'deepseek-v4.1-flash-1214'],
    [/Anthropic Messages/, '<MODEL_ID>'],
  ] as const) {
    await user.click(screen.getByRole('tab', { name: tab }))
    await user.click(
      screen.getByRole('button', { name: /Example request body/ })
    )
    await user.click(screen.getByRole('button', { name: 'Copy request body' }))
    expect(JSON.parse(await navigator.clipboard.readText()).model).toBe(model)
  }
  await user.click(
    screen.getByRole('button', { name: 'Where can I check the final cost?' })
  )
  expect(
    await screen.findByRole('link', { name: 'Common Logs' })
  ).toHaveAttribute('href', '/usage-logs/common')
})

it('follows the live sign-in, group permissions and automatic order without sorting by price', async () => {
  openAbout(sample)
  const start = await screen.findByRole('region', { name: 'Quick start' })
  act(() => {
    client.setQueryData(STATUS_QUERY_KEY, {
      self_use_mode_enabled: true,
      github_oauth: true,
      linuxdo_oauth: true,
    })
    client.setQueryData(['pricing'], {
      success: true,
      vendors: [],
      auto_groups: ['Hidden', 'GPT', 'Luna'],
      group_ratio: { Hidden: 0.05, GPT: 0.12, Luna: 0.09, GPT极速: 0.3 },
      usable_group: { auto: '', GPT: '', Luna: '', GPT极速: '' },
      data: [
        {
          model_name: 'gpt-6.3-astra',
          enable_groups: ['Hidden', 'Luna', 'GPT', 'GPT极速'],
          supported_endpoint_types: ['openai-response'],
        },
      ],
    })
  })
  expect(await screen.findByText(/GitHub or Linux DO/)).toBeVisible()
  expect(start.querySelector('a[href="/sign-up"]')).toBeNull()
  const finder = screen.getByRole('region', { name: 'Choose a group' })
  expect(finder).toHaveTextContent('GPT → Luna')
  expect(finder).not.toHaveTextContent('Hidden')
  expect(finder).toHaveTextContent('GPT极速')
  expect(screen.getByRole('button', { name: 'Codex' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  act(() => {
    client.setQueryData(['pricing'], (old: object) => ({
      ...old,
      auto_groups: [],
    }))
  })
  expect(await screen.findByText(/No default match/)).toBeVisible()
  expect(finder).not.toHaveTextContent('First in Auto')
})
