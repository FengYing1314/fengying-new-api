/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { Wallet } from '@/features/wallet'
import type { TopupInfo } from '@/features/wallet/types'
import * as admin from '@/hooks/use-admin'
import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'
import { STATUS_QUERY_KEY } from '@/lib/status-query'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { BillingHistoryDialog } from '../billing-history-dialog'
import { PaymentConfirmDialog } from '../payment-confirm-dialog'

const i18n = createInstance()
const originalCurrency = { ...DEFAULT_CURRENCY_CONFIG }

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'zh',
    fallbackLng: false,
    nsSeparator: false,
    resources: { en, zh },
    interpolation: { escapeValue: false },
  })
  useSystemConfigStore.setState((state) => ({
    ...state,
    config: { ...state.config, currency: { ...originalCurrency } },
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
})

function renderDialog({
  paymentAmount = 6.5,
  calculating = false,
  topupAmount = 5,
  discountRate = 1,
} = {}) {
  return render(
    <I18nextProvider i18n={i18n}>
      <PaymentConfirmDialog
        open
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        topupAmount={topupAmount}
        paymentAmount={paymentAmount}
        paymentMethod={{ name: '支付宝', type: 'alipay' }}
        calculating={calculating}
        processing={false}
        discountRate={discountRate}
        usdExchangeRate={7}
      />
    </I18nextProvider>
  )
}

it('labels Alipay site credit separately from the unchanged CNY payment amount', () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...originalCurrency,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
    },
  })

  renderDialog()

  expect(screen.getByText('站内到账额度')).toBeVisible()
  expect(screen.getByText('实际支付（人民币）')).toBeVisible()
  expect(screen.getByText('¥35')).toBeVisible()
  expect(screen.getByText('¥6.5')).toBeVisible()
})

it.each([
  { paymentAmount: 6.5, calculating: true },
  { paymentAmount: 0, calculating: false },
])(
  'disables confirmation for $paymentAmount while calculating=$calculating',
  (props) => {
    renderDialog(props)
    expect(screen.getByRole('button', { name: '确认付款' })).toBeDisabled()
  }
)

it('shows only the whole credit units added in token mode', () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...originalCurrency,
      quotaDisplayType: 'TOKENS',
      quotaPerUnit: 500000,
    },
  })
  renderDialog({ paymentAmount: 5.5, topupAmount: 2_750_000 })
  expect(screen.getByText('2500000')).toBeVisible()
  expect(screen.getByText('¥5.5')).toBeVisible()
})

it('shows the discount rate instead of reversing a rounded price', () => {
  renderDialog({ paymentAmount: 6.18, discountRate: 0.95 })
  expect(screen.getByText('¥6.18')).toBeVisible()
  expect(screen.getByText('优惠 5%')).toBeVisible()
  expect(screen.queryByText('¥6.51')).toBeNull()
  expect(screen.queryByText('¥0.3253')).toBeNull()
})

async function renderWallet(
  initialAmount = 5,
  options: { pancake?: boolean; info?: Partial<TopupInfo>; plan?: boolean } = {}
) {
  const pancake = options.pancake ?? false
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })
  client.setQueryData(STATUS_QUERY_KEY, { price: 1 })
  const info = {
    enable_online_topup: true,
    enable_stripe_topup: true,
    min_topup: 5,
    stripe_min_topup: 10,
    pay_methods: [
      { name: 'Stripe', type: 'stripe', min_topup: '10' },
      { name: 'Alipay', type: 'alipay' },
    ],
    enable_waffo_pancake_topup: pancake,
    waffo_pancake_min_topup: 1_000_000,
    amount_options: pancake ? [1_000_000, 2_500_000] : [5, 10],
  }
  if (pancake) {
    info.pay_methods.push({
      name: 'Pancake',
      type: 'waffo_pancake',
      min_topup: '1000000',
    })
  }
  const responses: Record<string, unknown> = {
    '/api/user/topup/info': { ...info, ...options.info },
  }
  if (options.plan) {
    responses['/api/subscription/plans'] = [
      { plan: { id: 1, title: 'Test', price_amount: 10 } },
    ]
  }
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: { success: true, data: responses[url] },
  }))
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { message: 'success', data: '5.00' },
  })
  render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <Wallet />
      </I18nextProvider>
    </QueryClientProvider>
  )
  await screen.findByDisplayValue(String(initialAmount))
  return post
}

function setTokenCurrency() {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...originalCurrency,
      quotaDisplayType: 'TOKENS',
      quotaPerUnit: 500000,
      usdExchangeRate: 7,
    },
  })
}

it('quotes the token minimum and respects the separate Stripe threshold', async () => {
  setTokenCurrency()
  const post = await renderWallet(2_500_000)
  expect(screen.getByRole('spinbutton')).toHaveAttribute('min', '2500000')
  expect(post).toHaveBeenCalledWith(
    '/api/user/amount',
    { amount: 2_500_000 },
    expect.anything()
  )
  expect(screen.getByRole('button', { name: /Stripe/ })).toBeDisabled()
})

it('keeps a lower Pancake preset usable independently of Alipay', async () => {
  setTokenCurrency()
  const post = await renderWallet(1_000_000, { pancake: true })
  expect(post).toHaveBeenCalledWith(
    '/api/user/waffo-pancake/amount',
    { amount: 1_000_000 },
    expect.anything()
  )
  expect(screen.getByRole('button', { name: 'Pancake' })).toBeEnabled()
  expect(screen.getByRole('button', { name: /Alipay/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: /1,000,000/ })).toBeEnabled()
})

it('discards a pending quote when the system changes the request unit', async () => {
  const post = await renderWallet()
  const finish = deferResponse({ message: 'success', data: '9.00' })
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  act(() => setTokenCurrency())
  await waitFor(() =>
    expect(screen.getByRole('spinbutton')).toHaveValue(2_500_000)
  )
  await act(async () => finish())
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 2_500_000 },
    expect.anything()
  )
  expect(screen.queryByRole('alertdialog')).toBeNull()
  act(() =>
    useSystemConfigStore.getState().setConfig({ currency: originalCurrency })
  )
  await waitFor(() => expect(screen.getByRole('spinbutton')).toHaveValue(5))
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 5 },
    expect.anything()
  )
})

function deferResponse(data: { message: string; data?: unknown }) {
  let finish!: () => void
  vi.mocked(api.post).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ data })
      })
  )
  return () => finish()
}

it('requires another quote and a new confirmation after a payment is rejected', async () => {
  const post = await renderWallet()
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  const confirm = await screen.findByRole('button', { name: '确认付款' })
  post.mockResolvedValueOnce({
    data: { message: 'error', message_key: 'Payment request failed' },
  })
  fireEvent.click(confirm)
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  post.mockResolvedValueOnce({ data: { message: 'success', data: '6.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  expect(await screen.findByText('¥6')).toBeVisible()
  expect(
    post.mock.calls.filter(([url]) => url === '/api/user/pay')
  ).toHaveLength(1)
})

it('keeps confirmation open on Escape while an order is being created', async () => {
  await renderWallet()
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  const confirm = await screen.findByRole('button', { name: '确认付款' })
  const finish = deferResponse({ message: 'error' })
  fireEvent.click(confirm)
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
  expect(screen.getByRole('button', { name: '确认付款' })).toBeDisabled()
  await act(async () => finish())
})

it('previews an eligible method on load and after cancelling a higher-minimum method', async () => {
  const post = await renderWallet()
  expect(post).toHaveBeenCalledWith(
    '/api/user/amount',
    { amount: 5 },
    expect.anything()
  )
  const input = screen.getByRole('spinbutton')
  fireEvent.change(input, { target: { value: '10' } })
  fireEvent.click(screen.getByRole('button', { name: 'Stripe' }))
  fireEvent.click(await screen.findByRole('button', { name: '取消' }))
  post.mockClear()
  fireEvent.change(input, { target: { value: '5' } })
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 5 },
    expect.anything()
  )
})

it('ignores a late method quote after editing the amount', async () => {
  const post = await renderWallet()
  const finish = deferResponse({ message: 'success', data: '5.00' })
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  post.mockResolvedValueOnce({ data: { message: 'success', data: '10.25' } })
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '10' } })
  await act(async () => finish())
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByText('10.25')).toBeVisible()
})

const usdt = {
  bepusdt_trade_types: ['usdt.trc20'],
  bepusdt_min_topup: 5,
}

it.each([
  {},
  { ...usdt, bepusdt_trade_types: [] },
  { ...usdt, bepusdt_trade_types: ['usdt.unknown'] },
  { ...usdt, payment_compliance_confirmed: false },
])('does not offer a USDT network without authorization (%j)', async (info) => {
  await renderWallet(5, { info })
  expect(screen.queryByRole('button', { name: /USDT/ })).toBeNull()
})

it('quotes and confirms one selected USDT network when Epay is disabled', async () => {
  const user = userEvent.setup()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const post = await renderWallet(5, {
    info: {
      ...usdt,
      enable_online_topup: false,
      enable_stripe_topup: false,
      bepusdt_trade_types: [
        'usdt.erc20',
        'usdt.solana',
        'usdt.solana',
        'unknown',
      ],
    },
  })
  expect(screen.queryByRole('button', { name: /Alipay/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /Stripe/ })).toBeNull()
  expect(screen.getAllByRole('button', { name: /USDT/ })).toHaveLength(2)
  post.mockResolvedValueOnce({ data: { message: 'success', data: '6.50' } })
  screen.getByRole('button', { name: /USDT.*Solana/ }).focus()
  await user.keyboard('{Enter}')
  const confirm = await screen.findByRole('button', { name: '确认付款' })
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 5 },
    expect.anything()
  )
  expect(screen.getByText('订单金额（人民币）')).toBeVisible()
  expect(screen.getByText('¥6.5')).toBeVisible()
  expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
    /收银台.*网络.*USDT/
  )
  const pay_link = 'https://pay.fy-meow.com/pay/checkout/Ax12By34Cz56De78Fg'
  const finish = deferResponse({ message: 'success', data: { pay_link } })
  post.mockClear()
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  expect(confirm).toBeDisabled()
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith(
    '/api/user/bepusdt/pay',
    { amount: 5, payment_method: 'usdt.solana', quoted_money: '6.50' },
    expect.anything()
  )
  expect(open).not.toHaveBeenCalled()
  await act(async () => finish())
  expect(open).toHaveBeenCalledWith(pay_link, '_self')
})

it('keeps the USDT minimum in request units while respecting Alipay in token mode', async () => {
  setTokenCurrency()
  await renderWallet(2_500_000, { info: { ...usdt, bepusdt_min_topup: 10 } })
  expect(screen.getByRole('button', { name: /TRC20.*5000000/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: /Alipay/ })).toBeEnabled()
})

it('blocks only USDT when the confirmed CNY quote falls below ¥5', async () => {
  const post = await renderWallet(5, { info: usdt })
  post.mockResolvedValueOnce({ data: { message: 'success', data: '4.99' } })
  fireEvent.click(screen.getByRole('button', { name: /TRC20/ }))
  expect(
    await screen.findByRole('button', { name: /TRC20.*¥5/ })
  ).toBeDisabled()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByRole('button', { name: /Alipay/ })).toBeEnabled()
  post.mockResolvedValueOnce({ data: { message: 'success', data: '5.25' } })
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '6' } })
  await screen.findByText('5.25')
  expect(screen.getByRole('button', { name: /TRC20/ })).toBeEnabled()
})

it('does not include top-up networks among subscription payment methods', async () => {
  const user = userEvent.setup()
  await renderWallet(5, { info: usdt, plan: true })
  expect(screen.getByRole('button', { name: /TRC20/ })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: '立即订阅' }))
  await user.click(await screen.findByDisplayValue('Alipay'))
  expect(await screen.findByRole('option', { name: 'Alipay' })).toBeVisible()
  expect(screen.queryByRole('option', { name: /USDT/ })).toBeNull()
})

it.each([
  {
    message: 'success',
    data: {
      pay_link:
        'https://pay.fy-meow.com.invalid/pay/checkout/Ax12By34Cz56De78Fg',
    },
  },
  { message: 'error', message_key: 'Payment request failed' },
])(
  'rejects an invalid USDT order or redirect and allows a fresh quote (%j)',
  async (data) => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const post = await renderWallet(5, {
      info: { ...usdt, bepusdt_trade_types: ['usdt.bep20'] },
    })
    fireEvent.click(screen.getByRole('button', { name: /BEP20/ }))
    const confirm = await screen.findByRole('button', { name: '确认付款' })
    post.mockResolvedValueOnce({ data })
    fireEvent.click(confirm)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /BEP20/ }))
    await screen.findByRole('alertdialog')
    expect(post).toHaveBeenLastCalledWith(
      '/api/user/amount',
      { amount: 5 },
      expect.anything()
    )
  }
)

it('labels USDT orders in CNY and reserves manual completion for Alipay', async () => {
  vi.spyOn(admin, 'useIsAdmin').mockReturnValue(true)
  const items = ['bepusdt', 'epay'].map((provider, id) => ({
    id: id + 1,
    user_id: 3,
    trade_no: `${provider}-order`,
    payment_provider: provider,
    payment_method: id === 0 ? 'usdt.solana' : 'alipay',
    amount: 5,
    money: 6.25,
    status: 'pending',
    create_time: 1700000000,
  }))
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { items, total: 2 } },
  })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true } })
  render(
    <I18nextProvider i18n={i18n}>
      <BillingHistoryDialog open onOpenChange={vi.fn()} />
    </I18nextProvider>
  )
  expect(await screen.findByText('USDT (Solana)')).toBeVisible()
  expect(screen.getByText('订单金额（人民币）')).toBeVisible()
  expect(screen.getByText('¥6.25')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '补单' }))
  fireEvent.click(await screen.findByRole('button', { name: '确认' }))
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/user/topup/complete', {
      trade_no: 'epay-order',
    })
  )
})
