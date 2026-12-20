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
import { fireEvent, render, screen, within } from '@testing-library/react'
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

function Harness() {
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
                options={options}
                models={pricing.map((item) => item.model_name)}
                autoGroups={[]}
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
  vi.restoreAllMocks()
})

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
