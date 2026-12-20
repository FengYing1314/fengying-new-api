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
import { QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { useForm } from 'react-hook-form'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { Form, FormField } from '@/components/ui/form'
import { api } from '@/lib/api'
import { createAppQueryClient } from '@/lib/query-client'

import { ApiKeyGroupPicker } from '../api-key-group-picker'

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: {} } },
})
const onInternalError = vi.fn()
const client = createAppQueryClient(onInternalError)
const options = [
  { value: 'primary', label: 'Primary', ratio: 0.0579967115 },
  { value: 'shared', label: 'Shared', ratio: 0 },
]
const pricing = [
  { model_name: 'gpt-6.3-astra', enable_groups: ['primary'] },
  { model_name: 'gpt-6.2-astra', enable_groups: ['shared'] },
  { model_name: 'deepseek-v4.1-flash-1214', enable_groups: ['shared'] },
  { model_name: 'unknown', enable_groups: ['shared'] },
]

function Harness(props: {
  groups?: { value: string; label: string; ratio?: number | string }[]
  models?: string[]
  autoGroups?: string[]
}) {
  const form = useForm({ defaultValues: { group: 'primary' } })
  return (
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <Form {...form}>
          <FormField
            control={form.control}
            name='group'
            render={({ field }) => (
              <ApiKeyGroupPicker
                open
                loading={false}
                options={props.groups ?? options}
                models={props.models ?? pricing.map((item) => item.model_name)}
                autoGroups={props.autoGroups ?? []}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
        </Form>
      </I18nextProvider>
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: pricing },
  })
})
afterEach(() => {
  client.clear()
  onInternalError.mockClear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const groups = [
  { value: 'auto', label: 'auto', ratio: 'auto' },
  { value: 'primary', label: 'Primary', ratio: 0.1 },
  { value: 'backup', label: 'Backup', ratio: 0.3 },
  { value: 'MiMo', label: 'MiMo', ratio: 0.05 },
  { value: '国模特价', label: '国模特价', ratio: 0.05 },
]
const catalog = [
  {
    model_name: 'deepseek-v4',
    enable_groups: ['backup', 'primary', '国模特价'],
  },
  { model_name: 'deepseek-v4-fast', enable_groups: ['backup'] },
  {
    model_name: 'mimo-v2.6-pro',
    enable_groups: ['MiMo', '国模特价', 'backup'],
  },
]

async function renderGroups(autoGroups: string[], available = groups) {
  vi.mocked(api.get).mockResolvedValue({
    data: { success: true, data: catalog },
  })
  render(
    <Harness
      groups={available}
      models={catalog.map((entry) => entry.model_name)}
      autoGroups={autoGroups}
    />
  )
  return screen.findByRole('button', { name: 'MiMo' })
}

test('compares a single model against the effective Auto order without selecting or reordering groups', async () => {
  vi.stubGlobal('location', new URL('https://api.fy-meow.com/'))
  await renderGroups(['MiMo', 'primary'])
  fireEvent.click(screen.getByRole('combobox', { name: 'Group' }))
  await waitFor(() => expect(screen.getByText('Everyday use')).toBeVisible())
  const input = screen.getByPlaceholderText('Search...')
  fireEvent.input(input, { target: { value: 'deepseek' } })
  expect(screen.queryByText('Lower rate')).toBeNull()
  fireEvent.input(input, { target: { value: 'deepseek-v4' } })
  const choices = screen.getAllByRole('option')
  expect(choices).toHaveLength(4)
  expect(choices[1]).toHaveTextContent('First in Auto')
  expect(choices[2]).toHaveTextContent('Higher-rate alternative')
  expect(choices[3]).toHaveTextContent('Lower rate')
  expect(screen.getByRole('combobox', { name: 'Group' })).toHaveTextContent(
    'Primary'
  )
  expect(api.get).toHaveBeenCalledTimes(1)
})

test.each([
  ['api.fengying.xin', ['MiMo'], 0.05, true],
  ['api.fy-meow.com', ['primary'], 0.05, false],
  ['api.fy-meow.com', ['MiMo', 'backup'], 0.05, false],
  ['api.fengying.xin', ['MiMo'], 0.06, false],
  ['example.org', ['MiMo'], 0.05, false],
] as const)(
  'MiMo guidance on %s with Auto %j and rate %s requires matching access and rates',
  async (host, order, rate, show) => {
    vi.stubGlobal('location', new URL(`https://${host}/`))
    const vendor = await renderGroups(
      [...order],
      groups.map((group) =>
        group.value === 'MiMo' ? { ...group, ratio: rate } : group
      )
    )
    fireEvent.click(vendor)
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }))
    expect(screen.getByRole('option', { name: /国模特价/ })).toBeInTheDocument()
    expect(Boolean(screen.queryByText(/For MiMo, choose auto or MiMo/))).toBe(
      show
    )
    if (host === 'example.org') {
      expect(screen.queryByText('Everyday use')).toBeNull()
    }
  }
)

describe('Key group picker', () => {
  test('keeps group choices usable when the optional model catalog returns HTTP 500', async () => {
    vi.mocked(api.get).mockRejectedValue({ response: { status: 500 } })
    render(<Harness />)
    expect(
      await screen.findByText(/Vendor filters are unavailable/)
    ).toBeVisible()
    expect(onInternalError).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }))
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  test('uses a responsive grid with keyboard selection and preserves the visible current group', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const vendors = await screen.findByRole('group', { name: 'Vendor' })
    expect(vendors).toHaveClass('grid-cols-3', 'sm:grid-cols-5')
    const all = within(vendors).getByRole('button', {
      name: 'All',
      pressed: true,
    })
    all.focus()
    await user.keyboard('{ArrowRight}{ArrowRight} ')
    expect(
      within(vendors).getByRole('button', { name: 'DeepSeek', pressed: true })
    ).toHaveFocus()
    const trigger = screen.getByRole('combobox', { name: 'Group' })
    expect(trigger).toHaveTextContent('Primary')
    expect(trigger).toHaveTextContent('0.0579967115x')
    expect(trigger).toHaveAccessibleDescription(/outside this filter/)
    await user.click(trigger)
    const shared = screen.getByRole('option')
    expect(shared).toHaveTextContent('DeepSeek V4.1 Flash 1214')
    expect(shared).toHaveTextContent('0x')
  })

  test('finds a group by exact request name and only highlights supported models', async () => {
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: 'OpenAI' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Group' }))
    const input = screen.getByPlaceholderText('Search...')
    fireEvent.input(input, { target: { value: 'gpt-6.2-astra' } })
    expect(screen.getByRole('option')).toHaveTextContent('Shared')
    expect(screen.getByRole('option')).not.toHaveTextContent('GPT-6.3')
    fireEvent.input(input, { target: { value: 'Codex Responses' } })
    expect(screen.getByRole('option')).toHaveTextContent('GPT-6.3 Astra')
  })
})
