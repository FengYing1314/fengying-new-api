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
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterAll, beforeAll, afterEach, expect, it, vi } from 'vitest'

import { PublicHeader } from '@/components/layout/components/public-header'
import { api } from '@/lib/api'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import { useNotificationStore } from '@/stores/notification-store'

const getAnimationsDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'getAnimations'
)

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
})

afterAll(() => {
  if (getAnimationsDescriptor) {
    Object.defineProperty(
      HTMLElement.prototype,
      'getAnimations',
      getAnimationsDescriptor
    )
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
  }
})

let client: QueryClient
afterEach(() => {
  cleanup()
  client?.clear()
  useNotificationStore.setState({ lastReadNotice: '' })
  localStorage.removeItem('notification-storage')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function mount(path: string, content: string | null = 'Welcome') {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(STATUS_QUERY_KEY, { version: 'v1' })
  if (content !== null) {
    client.setQueryData(['notice'], { success: true, data: content })
  }
  const root = createRootRoute({
    component: () => <PublicHeader showSystemUpdate={false} />,
  })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '$' }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>
  )
  return router
}

it('does not reopen a read overview notice on browser back then forward', async () => {
  const router = await mount('/keys')
  await act(async () => {
    await router.navigate({
      to: '/dashboard/$section',
      params: { section: 'overview' },
    })
  })
  expect(
    await screen.findByText('Welcome', {}, { timeout: 2000 })
  ).toBeVisible()
  await act(async () => {
    router.history.back()
  })
  await waitFor(() => expect(screen.queryByText('Welcome')).toBeNull())
  await act(async () => {
    router.history.forward()
  })
  await waitFor(() =>
    expect(router.state.location.pathname).toBe('/dashboard/overview')
  )
  expect(screen.queryByText('Welcome')).toBeNull()
})

it('marks a late notice only after the open bell actually shows it', async () => {
  const user = userEvent.setup()
  let finish!: () => void
  const response = new Promise<void>((resolve) => {
    finish = resolve
  })
  vi.spyOn(api, 'get').mockImplementation(async () => {
    await response
    return { data: { success: true, data: '  **Updated**  ' } }
  })
  await mount('/', null)
  await user.click(screen.getByRole('button', { name: 'Notifications' }))
  await user.click(screen.getByRole('tab', { name: 'Timeline' }))
  finish()
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(useNotificationStore.getState().lastReadNotice).toBe('')
  await user.click(screen.getByRole('tab', { name: 'Notice' }))
  expect(await screen.findByText('Updated')).toBeVisible()
  expect(useNotificationStore.getState().lastReadNotice).toBe('**Updated**')
  await user.keyboard('{Escape}')
  expect(screen.queryByText('Updated')).toBeNull()
})

it('shows fresh content once, supports Escape and reopens from the bell', async () => {
  const user = userEvent.setup()
  await mount('/')
  expect(
    await screen.findByText('Welcome', {}, { timeout: 2000 })
  ).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByText('Welcome')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Notifications' }))
  expect(
    await screen.findByText('Welcome', {}, { timeout: 2000 })
  ).toBeVisible()
  await user.keyboard('{Escape}')
  act(() => {
    client.setQueryData(['notice'], { success: true, data: 'Announcement two' })
  })
  await user.click(
    await screen.findByRole('button', { name: 'Got it' }, { timeout: 2000 })
  )
  expect(screen.queryByText('Announcement two')).toBeNull()
  expect(
    JSON.parse(localStorage.getItem('notification-storage') ?? '{}').state
      .lastReadNotice
  ).toBe('Announcement two')
})

it.each([
  '/keys',
  '/wallet',
  '/sign-in',
  '/sign-up',
  '/?trade_no=sample',
  '/dashboard/overview?payment=success',
])('does not interrupt %s', async (path) => {
  vi.useFakeTimers()
  await mount(path)
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(useNotificationStore.getState().lastReadNotice).toBe('')
})

it('does not take focus from an editor or mark the notice read', async () => {
  vi.useFakeTimers()
  await mount('/')
  render(<textarea aria-label='Draft' />)
  const editor = screen.getByRole('textbox')
  editor.focus()
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(editor).toHaveFocus()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(useNotificationStore.getState().lastReadNotice).toBe('')
})

it('stays silent for a failed notice and leaves the manual bell available', async () => {
  vi.spyOn(api, 'get').mockRejectedValue(new Error('offline'))
  await mount('/', null)
  await waitFor(() =>
    expect(client.getQueryState(['notice'])?.status).toBe('error')
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeEnabled()
})

it('skips empty notices and does not overlay an existing dialog', async () => {
  vi.useFakeTimers()
  await mount('/', '  ')
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(screen.queryByRole('dialog')).toBeNull()
  render(<section role='dialog' aria-label='Settings' />)
  act(() => {
    client.setQueryData(['notice'], { success: true, data: 'Welcome' })
  })
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(useNotificationStore.getState().lastReadNotice).toBe('')
})
