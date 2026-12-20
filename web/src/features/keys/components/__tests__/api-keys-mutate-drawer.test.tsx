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
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { ApiKey } from '../../types'

const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const { api } = await import('@/lib/api')
const { createAppQueryClient } = await import('@/lib/query-client')
const { ApiKeysProvider } = await import('../api-keys-provider')
const { ApiKeysMutateDrawer } = await import('../api-keys-mutate-drawer')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: {} } },
})

type ApiMethod = (url: string, data?: unknown) => Promise<{ data: unknown }>
type MockableApi = {
  get: ApiMethod
  post: ApiMethod
}
type RenderedDrawer = {
  queryClient: InstanceType<typeof QueryClient>
}

const apiClient = api as unknown as MockableApi
const originalGet = apiClient.get
const originalPost = apiClient.post
let renderedDrawer: RenderedDrawer | null = null

const catalog = [
  { model_name: 'gpt-6.3-astra', enable_groups: ['default'] },
  { model_name: 'deepseek-v4.1-flash-1214', enable_groups: ['vip'] },
]
const availableModels = catalog.map((item) => item.model_name)

function installApiFixtures(createdPayloads: Array<Record<string, unknown>>) {
  apiClient.get = async (url) => {
    switch (url) {
      case '/api/status':
        return { data: { data: { default_use_auto_group: true } } }
      case '/api/user/models':
        return { data: { success: true, data: availableModels } }
      case '/api/pricing':
        return { data: { success: true, data: catalog } }
      case '/api/user/self/groups':
        return {
          data: {
            success: true,
            data: {
              auto: { desc: 'Automatic routing', ratio: 'auto' },
              default: { desc: 'Standard access', ratio: 1 },
              vip: { desc: 'Priority access', ratio: 2 },
            },
          },
        }
      case '/api/token/auto-groups':
        return {
          data: {
            success: true,
            data: { groups: ['vip', 'default'], max_count: 3 },
          },
        }
      default:
        throw new Error(`Unexpected GET ${url}`)
    }
  }
  apiClient.post = async (url, data) => {
    expect(url).toBe('/api/token/')
    expect(data && typeof data === 'object').toBeTruthy()
    createdPayloads.push(data as Record<string, unknown>)
    return { data: { success: true, data: {} } }
  }
}

function mountDrawer(
  queryClient: InstanceType<typeof QueryClient>,
  currentRow?: ApiKey
) {
  renderedDrawer = { queryClient }

  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <ApiKeysProvider>
          <ApiKeysMutateDrawer
            open
            currentRow={currentRow}
            onOpenChange={() => undefined}
          />
        </ApiKeysProvider>
      </I18nextProvider>
    </QueryClientProvider>
  )
}

async function renderDrawer(currentRow?: ApiKey): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const freshAt = Date.now() + 60_000
  queryClient.setQueryData(
    ['status'],
    { default_use_auto_group: true },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-models'],
    { success: true, data: availableModels },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['user-groups'],
    {
      success: true,
      data: {
        auto: { desc: 'Automatic routing', ratio: 'auto' },
        default: { desc: 'Standard access', ratio: 1 },
        vip: { desc: 'Priority access', ratio: 2 },
      },
    },
    { updatedAt: freshAt }
  )
  queryClient.setQueryData(
    ['token-auto-groups'],
    {
      success: true,
      data: { groups: ['vip', 'default'], max_count: 3 },
    },
    { updatedAt: freshAt }
  )
  mountDrawer(queryClient, currentRow)
  await waitFor(
    () => {
      const saveButton = findButton('Save changes', false)
      expect(saveButton).toBeEnabled()
    },
    { timeout: 1500 }
  )
}

function findButton(text: string, required: true): HTMLButtonElement
function findButton(text: string, required: false): HTMLButtonElement | null
function findButton(text: string, required = true): HTMLButtonElement | null {
  const button = screen
    .queryAllByRole<HTMLButtonElement>('button')
    .find((candidate) => candidate.textContent?.includes(text))
  if (required && !button) {
    throw new Error(`Expected button containing "${text}"`)
  }
  return button ?? null
}

function getControlByLabel(labelText: 'Name' | 'Quantity'): HTMLInputElement
function getControlByLabel(labelText: 'Group'): HTMLButtonElement
function getControlByLabel(labelText: 'Auto group order'): HTMLElement
function getControlByLabel(labelText: string): HTMLElement {
  const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
    (candidate) => candidate.textContent?.trim() === labelText
  )
  if (!label) {
    throw new Error(`Expected label "${labelText}"`)
  }

  const control =
    label.control ??
    label
      .closest('[data-slot="form-item"]')
      ?.querySelector<HTMLElement>(
        '[data-slot="form-control"], input, textarea, button[role="combobox"], [role="group"]'
      )
  if (!control) {
    throw new Error(`Expected control for label "${labelText}"`)
  }
  return control
}

function changeInput(input: HTMLInputElement, value: string): void {
  fireEvent.input(input, { target: { value } })
}

function selectComboboxOption(
  trigger: HTMLButtonElement,
  optionDescription: string
): void {
  fireEvent.click(trigger)
  const option = [
    ...document.querySelectorAll<HTMLElement>('[data-slot="command-item"]'),
  ].find((candidate) => candidate.textContent?.includes(optionDescription))
  if (!option) {
    throw new Error(`Expected option containing "${optionDescription}"`)
  }
  fireEvent.click(option)
}

afterEach(() => {
  vi.restoreAllMocks()
  apiClient.get = originalGet
  apiClient.post = originalPost
  localStorage.clear()
  if (renderedDrawer) {
    renderedDrawer.queryClient.clear()
    renderedDrawer = null
  }
})

describe('API keys mutate drawer Auto group integration', () => {
  test('inherits the root Auto order and sends an empty override for every batch-created key', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderDrawer()

    const groupTrigger = getControlByLabel('Group')
    expect(groupTrigger.textContent?.includes('auto')).toBe(true)
    expect(
      document.body.textContent?.includes(
        'Using the complete global Auto order (2 groups)'
      )
    ).toBe(true)
    expect(
      [
        ...document.querySelectorAll('[data-slot="global-auto-order-name"]'),
      ].map((item) => item.textContent)
    ).toEqual(['vip', 'default'])
    expect(findButton('Restore global Auto', true).disabled).toBe(true)

    changeInput(getControlByLabel('Name'), 'batch')
    changeInput(getControlByLabel('Quantity'), '2')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(2))

    expect(createdPayloads.length).toBe(2)
    expect(createdPayloads[0]?.name).toBe('batch')
    for (const payload of createdPayloads) {
      expect(payload.group).toBe('auto')
      expect(payload.auto_groups).toEqual([])
      expect(payload.cross_group_retry).toBe(true)
    }
  })

  test('preserves an unsaved custom order and mode after Auto to ordinary to Auto changes', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderDrawer()

    const autoOrderControl = getControlByLabel('Auto group order')
    const addGroupTrigger = autoOrderControl.querySelector<HTMLButtonElement>(
      'button[role="combobox"]'
    )
    if (!addGroupTrigger) {
      throw new Error('Expected Auto group order combobox')
    }
    selectComboboxOption(addGroupTrigger, 'Priority access')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    const groupTrigger = getControlByLabel('Group')
    selectComboboxOption(groupTrigger, 'Standard access')
    expect(document.querySelector('button[aria-label="Remove vip"]')).toBe(null)
    selectComboboxOption(groupTrigger, 'auto')

    expect(
      document.querySelector('button[aria-label="Remove vip"]')
    ).toBeTruthy()
    expect(document.body.textContent?.includes('1 / 3 groups selected')).toBe(
      true
    )
    expect(findButton('Restore global Auto', true).disabled).toBe(false)

    changeInput(getControlByLabel('Name'), 'custom')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.auto_groups).toEqual(['vip'])
  })
})

const existingKey: ApiKey = {
  id: 1,
  name: 'expiring',
  key: '',
  status: 1,
  remain_quota: 0,
  used_quota: 0,
  unlimited_quota: true,
  expired_time: 2000000000,
  created_time: 1,
  accessed_time: 0,
  group: 'default',
  auto_groups: [],
  cross_group_retry: false,
  model_limits_enabled: false,
  model_limits: '',
  allow_ips: '',
  allow_user_quota_query: true,
}

describe('API key group loading and selection', () => {
  test.each([
    ['/api/token/auto-groups', 'token-auto-groups'],
    ['/api/user/models', 'user-models'],
  ])(
    'keeps a fixed group and its model limits editable when %s fails',
    async (endpoint, queryKey) => {
      const key = {
        ...existingKey,
        model_limits_enabled: true,
        model_limits: 'gpt-6.3-astra',
      }
      installApiFixtures([])
      const get = apiClient.get
      apiClient.get = async (url) => {
        if (url === endpoint) {
          throw new Error('Unavailable', { cause: { status: 500 } })
        }
        if (url === '/api/token/1') {
          return { data: { success: true, data: key } }
        }
        return get(url)
      }
      const put = vi
        .spyOn(api, 'put')
        .mockResolvedValue({ data: { success: true } })
      const redirect = vi.fn()
      const client = createAppQueryClient(redirect)
      mountDrawer(client, key)
      const save = await screen.findByRole('button', { name: 'Save changes' })
      await waitFor(() => expect(save).toBeEnabled())
      expect(redirect).not.toHaveBeenCalled()
      expect(client.getQueryState([queryKey])?.status).toBe('error')
      if (queryKey === 'user-models') {
        expect(await screen.findByRole('alert')).toHaveTextContent(
          'Failed to load models'
        )
      }
      changeInput(getControlByLabel('Name'), 'renamed')
      fireEvent.click(save)
      await waitFor(() =>
        expect(put).toHaveBeenCalledWith(
          '/api/token/',
          expect.objectContaining({
            id: 1,
            name: 'renamed',
            group: 'default',
            model_limits_enabled: true,
            model_limits: 'gpt-6.3-astra',
            auto_groups: [],
            cross_group_retry: false,
          })
        )
      )
    }
  )

  test('blocks a failed default Auto order but lets the user explicitly create a fixed key', async () => {
    const created: Array<Record<string, unknown>> = []
    installApiFixtures(created)
    const get = apiClient.get
    let failAuto!: () => void
    const pending = new Promise<never>((_, reject) => {
      failAuto = () => reject({ response: { status: 500 } })
    })
    apiClient.get = (url) =>
      url === '/api/token/auto-groups' ? pending : get(url)
    const onInternalError = vi.fn()
    const client = createAppQueryClient(onInternalError)
    client.setDefaultOptions({ queries: { retry: false } })
    mountDrawer(client)
    await waitFor(() =>
      expect(getControlByLabel('Group')).toHaveTextContent('auto')
    )
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    const name = getControlByLabel('Name')
    changeInput(name, 'manual')
    failAuto()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Auto group order'
    )
    expect(onInternalError).not.toHaveBeenCalled()
    expect(save).toBeDisabled()
    await act(async () => {
      if (!name.form) throw new Error('Missing API key form')
      fireEvent.submit(name.form)
    })
    expect(created).toHaveLength(0)
    selectComboboxOption(getControlByLabel('Group'), 'Priority access')
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(created).toHaveLength(1))
    expect(created[0]).toMatchObject({
      name: 'manual',
      group: 'vip',
      auto_groups: [],
      cross_group_retry: false,
    })
  })

  test.each([
    ['/api/token/auto-groups', 'Auto group order'],
    ['/api/user/self/groups', 'Unable to load groups'],
    ['/api/token/1', 'Failed to load API keys'],
  ])(
    'protects the stored Auto settings until %s succeeds on retry',
    async (endpoint, message) => {
      const key = {
        ...existingKey,
        group: 'auto',
        auto_groups: ['default', 'vip'],
        cross_group_retry: false,
        model_limits_enabled: true,
        model_limits: 'gpt-6.3-astra',
      }
      installApiFixtures([])
      const get = apiClient.get
      let failed = true
      apiClient.get = async (url) => {
        if (url === endpoint && failed) return { data: { success: false } }
        if (url === '/api/token/1') {
          return { data: { success: true, data: key } }
        }
        return get(url)
      }
      const put = vi
        .spyOn(api, 'put')
        .mockResolvedValue({ data: { success: true } })
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
      client.setQueryData(['api-key', 1], { success: true, data: existingKey })
      mountDrawer(client, key)
      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      const save = screen.getByRole('button', { name: 'Save changes' })
      expect(save).toBeDisabled()
      const retry = screen.getByRole('button', { name: 'Retry' })
      expect(retry.closest('[inert]')).toBeNull()
      failed = false
      fireEvent.click(retry)
      await waitFor(() => expect(save).toBeEnabled())
      fireEvent.click(save)
      await waitFor(() =>
        expect(put).toHaveBeenCalledWith(
          '/api/token/',
          expect.objectContaining({
            id: 1,
            group: 'auto',
            auto_groups: ['default', 'vip'],
            cross_group_retry: false,
            model_limits_enabled: true,
            model_limits: 'gpt-6.3-astra',
          })
        )
      )
    }
  )

  test('retains a withdrawn group and asks for an explicit replacement', async () => {
    const key = { ...existingKey, group: 'retired' }
    installApiFixtures([])
    const get = apiClient.get
    apiClient.get = async (url) =>
      url === '/api/token/1' ? { data: { success: true, data: key } } : get(url)
    const put = vi
      .spyOn(api, 'put')
      .mockResolvedValue({ data: { success: true } })
    mountDrawer(new QueryClient(), key)
    const trigger = await screen.findByRole<HTMLButtonElement>('combobox', {
      name: 'Group',
    })
    await waitFor(() => expect(trigger).toHaveTextContent('retired'))
    expect(trigger).toHaveAccessibleDescription(/no longer available/)
    expect(trigger).toHaveAttribute('aria-invalid', 'true')
    const save = screen.getByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    selectComboboxOption(trigger, 'Priority access')
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith(
        '/api/token/',
        expect.objectContaining({ group: 'vip' })
      )
    )
  })
})

describe('API key vendor filter', () => {
  test('creates a key with the explicitly selected group and no additional model limits', async () => {
    const created: Array<Record<string, unknown>> = []
    installApiFixtures(created)
    await renderDrawer()
    changeInput(getControlByLabel('Name'), 'filtered')
    fireEvent.click(await screen.findByRole('button', { name: 'OpenAI' }))
    fireEvent.click(getControlByLabel('Group'))
    expect(
      screen.queryByRole('option', { name: /Priority access/ })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: /Standard access/ }))
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(created).toHaveLength(1))
    expect(created[0]).toMatchObject({
      group: 'default',
      cross_group_retry: false,
      model_limits_enabled: false,
      model_limits: '',
    })
    expect(created[0]).not.toHaveProperty('vendor')
  })

  test('editing with an unrelated filter preserves the custom auto order, retry switch and allowed models', async () => {
    const key = {
      ...existingKey,
      group: 'auto',
      auto_groups: ['vip'],
      cross_group_retry: false,
      model_limits_enabled: true,
      model_limits: 'deepseek-v4.1-flash-1214',
    }
    installApiFixtures([])
    const get = apiClient.get
    apiClient.get = async (url) =>
      url === '/api/token/1' ? { data: { success: true, data: key } } : get(url)
    const put = vi
      .spyOn(api, 'put')
      .mockResolvedValue({ data: { success: true } })
    await renderDrawer(key)
    fireEvent.click(await screen.findByRole('button', { name: 'OpenAI' }))
    expect(getControlByLabel('Group')).toHaveTextContent('auto')
    expect(screen.getByRole('status')).toHaveTextContent(/outside this filter/)
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(put).toHaveBeenCalled())
    expect(put.mock.calls[0][1]).toMatchObject({
      id: 1,
      group: 'auto',
      auto_groups: ['vip'],
      cross_group_retry: false,
      model_limits_enabled: true,
      model_limits: 'deepseek-v4.1-flash-1214',
    })
    expect(put.mock.calls[0][1]).not.toHaveProperty('vendor')
  })
})

describe('API key expiry across editing sessions', () => {
  test.each(['close', 'save'] as const)(
    'keeps an uncached key non-expiring after %s of a key with an expiry',
    async (finish) => {
      installApiFixtures([])
      const first = existingKey
      const second = { ...first, id: 2, name: 'non-expiring', expired_time: -1 }
      let resolveDetail!: (value: { data: unknown }) => void
      const detail = new Promise<{ data: unknown }>((resolve) => {
        resolveDetail = resolve
      })
      const getFixture = apiClient.get
      const get = vi.spyOn(apiClient, 'get').mockImplementation((url) => {
        if (url === '/api/token/1') {
          return Promise.resolve({ data: { success: true, data: first } })
        }
        if (url === '/api/token/2') return detail
        return getFixture(url)
      })
      const put = vi
        .spyOn(api, 'put')
        .mockResolvedValue({ data: { success: true } })
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })
      renderedDrawer = { queryClient }
      const close = vi.fn()
      const tree = (currentRow: ApiKey, open: boolean) => (
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <ApiKeysProvider>
              <ApiKeysMutateDrawer
                open={open}
                currentRow={currentRow}
                onOpenChange={close}
              />
            </ApiKeysProvider>
          </I18nextProvider>
        </QueryClientProvider>
      )
      const view = render(tree(first, true))
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      await waitFor(() => expect(screen.getByLabelText('Time')).toBeEnabled())

      if (finish === 'save') {
        fireEvent.click(findButton('Save changes', true))
        await waitFor(() => expect(put).toHaveBeenCalled())
        expect(put.mock.calls[0][1]).toMatchObject({
          id: 1,
          expired_time: 2000000000,
        })
      } else {
        fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0])
      }
      await waitFor(() => expect(close.mock.calls[0]?.[0]).toBe(false))
      view.rerender(tree(first, false))
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      )
      view.rerender(tree(second, true))
      await waitFor(() => expect(get).toHaveBeenCalledWith('/api/token/2'))
      expect(findButton('Save changes', true)).toBeDisabled()
      expect(getControlByLabel('Name')).toHaveValue('')
      await act(async () =>
        resolveDetail({ data: { success: true, data: second } })
      )
      await waitFor(() =>
        expect(findButton('Save changes', true)).toBeEnabled()
      )
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() =>
        expect(put).toHaveBeenLastCalledWith(
          '/api/token/',
          expect.objectContaining({ id: 2, expired_time: -1 })
        )
      )
    }
  )

  test.each(['Never', 'Clear'])(
    'submits a non-expiring key when its date is cleared with %s',
    async (action) => {
      const payloads: Array<Record<string, unknown>> = []
      installApiFixtures(payloads)
      await renderDrawer()
      changeInput(getControlByLabel('Name'), 'no-expiry')
      fireEvent.click(screen.getByRole('button', { name: '1 Month' }))
      expect(screen.getByLabelText('Time')).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: action }))
      expect(
        screen.getByRole('button', { name: 'Never expires' })
      ).toBeVisible()
      expect(screen.getByLabelText('Time')).toBeDisabled()
      fireEvent.click(findButton('Save changes', true))
      await waitFor(() => expect(payloads).toHaveLength(1))
      expect(payloads[0]?.expired_time).toBe(-1)
    }
  )
})

describe('API keys mutate drawer user quota query switch', () => {
  test('sends false for a new key after the switch, which starts on, is turned off', async () => {
    const createdPayloads: Array<Record<string, unknown>> = []
    installApiFixtures(createdPayloads)
    await renderDrawer()

    fireEvent.click(findButton('Advanced Settings', true))
    const quotaQuerySwitch = await screen.findByRole('switch', {
      name: 'Allow querying user quota',
    })
    expect(quotaQuerySwitch).toBeChecked()
    fireEvent.click(quotaQuerySwitch)
    expect(quotaQuerySwitch).not.toBeChecked()

    changeInput(getControlByLabel('Name'), 'no-user-quota')
    fireEvent.click(findButton('Save changes', true))
    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]?.allow_user_quota_query).toBe(false)
  })
})
