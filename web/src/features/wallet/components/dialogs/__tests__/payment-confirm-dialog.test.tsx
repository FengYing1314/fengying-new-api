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
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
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
  initialAmount: number | null = 5,
  options: {
    pancake?: boolean
    info?: Partial<TopupInfo>
    plan?: boolean
    price?: number
    quote?: string
    responses?: Record<string, unknown>
  } = {}
) {
  const pancake = options.pancake ?? false
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } })
  client.setQueryData(STATUS_QUERY_KEY, {
    price: options.price ?? 1,
    quota_per_unit:
      useSystemConfigStore.getState().config.currency.quotaPerUnit,
  })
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
    ...options.responses,
  }
  if (options.plan) {
    responses['/api/subscription/plans'] = [
      { plan: { id: 1, title: 'Test', price_amount: 10 } },
    ]
  }
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: { success: responses[url] !== null, data: await responses[url] },
  }))
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      message: 'success',
      data: options.quote ?? '5.00',
      ...(options.info?.amount_currency === 'USD' ? usdQuote : {}),
    },
  })
  render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <Wallet />
      </I18nextProvider>
    </QueryClientProvider>
  )
  if (initialAmount !== null) {
    await screen.findByDisplayValue(String(initialAmount))
  }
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

const cnyRate = { cny_per_usd: 6.7087 }
const usdQuote = { amount_currency: 'USD', payment_currency: 'CNY' }
const usdInfo = {
  ...cnyRate,
  ...usdt,
  amount_currency: 'USD',
  min_topup: 1,
  bepusdt_min_topup: 1,
  amount_options: [1, 5, 10, 20, 50, 100],
}

function setUsdAccountCurrency() {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...originalCurrency,
      quotaDisplayType: 'USD',
      quotaPerUnit: 3_354_350,
    },
  })
}

it.each([
  ['Alipay', 'alipay', '/api/user/pay'],
  ['USDT (TRC20)', 'usdt.trc20', '/api/user/bepusdt/pay'],
])(
  'confirms one USD with a ¥6.71 quote and an accurate projected balance via %s',
  async (name, method, path) => {
    if (method === 'alipay') setUsdAccountCurrency()
    else setTokenCurrency()
    const post = await renderWallet(1, {
      info: usdInfo,
      quote: '6.71',
      responses: {
        '/api/user/self': { quota: 5_000_000 },
        '/api/status': { quota_per_unit: 3_354_350, quota_display_type: 'USD' },
      },
    })
    expect(await screen.findByText('$2.4906')).toBeVisible()
    expect(
      screen.getByRole('spinbutton', { name: '充值金额 (USD)' })
    ).toHaveAttribute('min', '1')
    expect(post).toHaveBeenCalledWith(
      '/api/user/amount',
      { amount: 1, amount_currency: 'USD' },
      expect.anything()
    )
    fireEvent.click(screen.getByRole('button', { name }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText('$1')).toBeVisible()
    expect(dialog.getByText('¥6.71')).toBeVisible()
    expect(dialog.getByText('$2.4906')).toBeVisible()
    expect(dialog.getByText(name, { ignore: 'title' })).toBeVisible()
    if (method === 'alipay') {
      expect(dialog.getByText('实际支付（人民币）')).toBeVisible()
    } else {
      expect(dialog.getByText('订单金额（人民币）')).toBeVisible()
      expect(dialog.getByText(/收银台.*网络.*USDT/)).toBeVisible()
    }
    post.mockResolvedValueOnce({ data: { message: 'error' } })
    fireEvent.click(dialog.getByRole('button', { name: '确认付款' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(post).toHaveBeenLastCalledWith(
      path,
      {
        amount: 1,
        amount_currency: 'USD',
        payment_method: method,
        quoted_money: '6.71',
        ...cnyRate,
      },
      expect.anything()
    )
  }
)

it('blocks a legacy CNY quote for a USD preset and requires a fresh marked quote', async () => {
  setUsdAccountCurrency()
  const post = await renderWallet(1, { info: usdInfo, quote: '6.71' })
  post.mockResolvedValue({ data: { message: 'success', data: '5.00' } })
  fireEvent.click(screen.getByRole('button', { name: /^\$5\b/ }))
  await screen.findByText(/Top-up settings changed/)
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  await screen.findByText(/Top-up settings changed/)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(post.mock.calls.every(([url]) => url === '/api/user/amount')).toBe(
    true
  )
  post.mockResolvedValue({
    data: { message: 'success', data: '33.54', ...usdQuote },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  expect(
    within(await screen.findByRole('alertdialog')).getByText('¥33.54')
  ).toBeVisible()
})

it('uses the USD presets and whole custom amounts without inferring a missing balance', async () => {
  setUsdAccountCurrency()
  const post = await renderWallet(1, { info: usdInfo, quote: '6.71' })
  const input = screen.getByRole('spinbutton')
  expect(
    screen
      .getAllByRole('button', { name: /^\$/ })
      .map((button) => button.textContent)
  ).toEqual([
    '$1≈ ¥6.71',
    '$5≈ ¥33.54',
    '$10≈ ¥67.09',
    '$20≈ ¥134.17',
    '$50≈ ¥335.44',
    '$100≈ ¥670.87',
  ])
  fireEvent.change(input, { target: { value: '9.5' } })
  expect(input).toHaveValue(1)
  post.mockClear()
  fireEvent.change(input, { target: { value: '0' } })
  expect(screen.getByRole('button', { name: /Alipay/ })).toBeDisabled()
  expect(post).not.toHaveBeenCalled()
  post.mockResolvedValue({
    data: { message: 'success', data: '114.05', ...usdQuote },
  })
  fireEvent.change(input, { target: { value: '17' } })
  expect(await screen.findByText('¥114.05')).toBeVisible()
  expect(screen.queryByText('充值后预计余额')).toBeNull()
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 17, amount_currency: 'USD' },
    expect.anything()
  )
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  expect(dialog.getByText('$17')).toBeVisible()
  expect(dialog.queryByText('充值后预计余额')).toBeNull()
})

it('allows a ¥10 balance subscription with exactly 5,000,000 quota units', async () => {
  setUsdAccountCurrency()
  const post = await renderWallet(5, {
    info: { ...cnyRate, ...usdt },
    plan: true,
    responses: { '/api/user/self': { quota: 5_000_000 } },
  })
  expect(screen.getByText('¥10.00')).toBeVisible()
  expect(screen.getAllByText('≈ $1.4906')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: '立即订阅' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByText('¥10.00')).toBeVisible()
  expect(dialog.getByText('≈ $1.4906')).toBeVisible()
  const pay = dialog.getByRole('button', { name: '使用余额支付' })
  expect(pay).toBeEnabled()
  post.mockResolvedValueOnce({ data: { success: true } })
  fireEvent.click(pay)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(post).toHaveBeenLastCalledWith('/api/subscription/balance/pay', {
    plan_id: 1,
  })
})

it('rejects a balance one unit short and retains Alipay for the same CNY plan', async () => {
  setUsdAccountCurrency()
  const post = await renderWallet(5, {
    info: cnyRate,
    plan: true,
    responses: { '/api/user/self': { quota: 4_999_999 } },
  })
  fireEvent.click(screen.getByRole('button', { name: '立即订阅' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByText(/¥9\.999998/)).toBeVisible()
  expect(dialog.getByRole('button', { name: '使用余额支付' })).toBeDisabled()
  await dialog.findByDisplayValue('Alipay')
  post.mockResolvedValueOnce({ data: { message: 'error' } })
  const pay = dialog.getByRole('button', { name: '支付' })
  fireEvent.click(pay)
  await waitFor(() => expect(pay).toBeEnabled())
  expect(post).toHaveBeenLastCalledWith('/api/subscription/epay/pay', {
    plan_id: 1,
    payment_method: 'alipay',
  })
})

it.each([
  [1, 500_000],
  [1.25, 625_000],
])(
  'transfers ¥%s in raw reward units and enforces the ¥1 minimum',
  async (amount, quota) => {
    setUsdAccountCurrency()
    const post = await renderWallet(5, {
      info: cnyRate,
      responses: { '/api/user/self': { aff_quota: 625_000 } },
    })
    fireEvent.click(screen.getByRole('button', { name: '转移到余额' }))
    const dialog = within(await screen.findByRole('dialog'))
    const input = dialog.getByRole('spinbutton', { name: '转移金额（人民币）' })
    const submit = dialog.getByRole('button', { name: '转移' })
    expect(input).toHaveValue(1)
    expect(input).toHaveAttribute('max', '1.25')
    expect(dialog.getByText(/最低.*¥1 ≈ \$0\.1491/)).toBeVisible()
    for (const value of ['0.99', '1.26']) {
      fireEvent.change(input, { target: { value } })
      expect(submit).toBeDisabled()
    }
    fireEvent.change(input, { target: { value: String(amount) } })
    expect(submit).toBeEnabled()
    post.mockResolvedValueOnce({ data: { success: true } })
    fireEvent.click(submit)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(post).toHaveBeenLastCalledWith('/api/user/aff_transfer', { quota })
  }
)

it('keeps USD subscription and transfer minimums without a CNY rate', async () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...originalCurrency,
      quotaDisplayType: 'USD',
      quotaPerUnit: 500_000,
    },
  })
  await renderWallet(5, {
    plan: true,
    responses: { '/api/user/self': { quota: 5_000_000, aff_quota: 499_999 } },
  })
  expect(screen.getByText('$10.00')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '转移到余额' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByRole('spinbutton', { name: '转移金额' })).toHaveValue(1)
  expect(dialog.getByRole('button', { name: '转移' })).toBeDisabled()
})

it('keeps the USD credit based on whole CNY face value when the Alipay quote is discounted', async () => {
  setUsdAccountCurrency()
  const post = await renderWallet(5, {
    info: {
      ...cnyRate,
      amount_options: [1, 5, 5.5, 10],
      discount: { 10: 0.8 },
    },
    price: 6.7087,
    responses: { '/api/user/self': { quota: 6_708_700 } },
  })
  expect(screen.getByText('$2')).toBeVisible()
  const input = screen.getByRole('spinbutton', { name: '充值金额（人民币）' })
  expect(input).toHaveAttribute('min', '5')
  expect(screen.getByRole('button', { name: /¥5.*≈ \$0.7453/ })).toBeEnabled()
  expect(screen.queryByRole('button', { name: /^¥1 / })).toBeNull()
  expect(screen.queryByRole('button', { name: /¥5\.5/ })).toBeNull()
  fireEvent.change(input, { target: { value: '7.5' } })
  expect(input).toHaveValue(5)
  post.mockResolvedValue({ data: { message: 'success', data: '8.00' } })
  fireEvent.click(screen.getByRole('button', { name: /¥10.*≈ \$1.4906/ }))
  expect(await screen.findByText('¥8')).toBeVisible()
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/amount',
    { amount: 10 },
    expect.anything()
  )
  expect(screen.getByText('$1.4906')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  expect(dialog.getByText('$1.4906')).toBeVisible()
  expect(dialog.getByText('¥8')).toBeVisible()
  post.mockResolvedValueOnce({ data: { message: 'error' } })
  fireEvent.click(dialog.getByRole('button', { name: '确认付款' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/pay',
    {
      amount: 10,
      payment_method: 'alipay',
      quoted_money: '8.00',
      ...cnyRate,
    },
    expect.anything()
  )
})

it('waits for a stale status refresh before showing the balance or confirming a USDT quote', async () => {
  setTokenCurrency()
  let finish!: () => void
  const status = new Promise((resolve) => {
    finish = () =>
      resolve({ quota_per_unit: 3_354_350, quota_display_type: 'USD' })
  })
  const post = await renderWallet(null, {
    info: { ...usdt, ...cnyRate },
    plan: true,
    responses: {
      '/api/status': status,
      '/api/user/self': { quota: 5_000_000 },
    },
  })
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/status'))
  expect(screen.queryByRole('button', { name: /TRC20|立即订阅/ })).toBeNull()
  expect(screen.queryByText('当前余额')).toBeNull()
  expect(post).not.toHaveBeenCalled()
  await act(async () => finish())
  expect(await screen.findByText('$1.49')).toBeVisible()
  expect(await screen.findByText('¥10.00')).toBeVisible()
  expect(
    vi.mocked(api.get).mock.calls.filter(([url]) => url === '/api/status')
  ).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /TRC20/ }))
  const dialog = within(await screen.findByRole('alertdialog'))
  expect(dialog.getByText('$0.7453')).toBeVisible()
  expect(dialog.getByText('¥5')).toBeVisible()
  post.mockResolvedValueOnce({ data: { message: 'error' } })
  fireEvent.click(dialog.getByRole('button', { name: '确认付款' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(post).toHaveBeenLastCalledWith(
    '/api/user/bepusdt/pay',
    {
      amount: 5,
      payment_method: 'usdt.trc20',
      quoted_money: '5.00',
      ...cnyRate,
    },
    expect.anything()
  )
})

it('blocks payment and offers a retry when the refreshed status still disagrees', async () => {
  const post = await renderWallet(null, {
    info: cnyRate,
    responses: { '/api/status': { quota_per_unit: 500_000 } },
  })
  const retry = await screen.findByRole('button', { name: '重试' })
  expect(screen.queryByRole('button', { name: /Alipay/ })).toBeNull()
  expect(post).not.toHaveBeenCalled()
  vi.mocked(api.get).mockResolvedValueOnce({
    data: {
      success: true,
      data: {
        enable_online_topup: true,
        min_topup: 5,
        pay_methods: [{ type: 'alipay', name: 'Alipay' }],
      },
    },
  })
  fireEvent.click(retry)
  expect(await screen.findByRole('button', { name: 'Alipay' })).toBeEnabled()
  expect(screen.getByRole('spinbutton', { name: '自定义金额' })).toHaveValue(5)
})

it.each([cnyRate, usdInfo])(
  'keeps Stripe in its original currency on a CNY gateway (%j)',
  async (info) => {
    setUsdAccountCurrency()
    const post = await renderWallet(info === usdInfo ? 1 : 5, { info })
    fireEvent.change(screen.getByRole('spinbutton'), {
      target: { value: '10' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Stripe' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(post).toHaveBeenLastCalledWith(
      '/api/user/stripe/amount',
      { amount: 10 },
      expect.anything()
    )
    expect(dialog.getByText('$10')).toBeVisible()
    post.mockResolvedValueOnce({ data: { message: 'error' } })
    fireEvent.click(dialog.getByRole('button', { name: '确认付款' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(post).toHaveBeenLastCalledWith(
      '/api/user/stripe/pay',
      {
        amount: 10,
        payment_method: 'stripe',
      },
      expect.anything()
    )
  }
)

it.each([undefined, 0, -1, Infinity])(
  'omits an unusable CNY rate (%s) from Epay orders',
  async (rate) => {
    const post = await renderWallet(5, { info: { cny_per_usd: rate } })
    fireEvent.click(screen.getByRole('button', { name: 'Alipay' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText('$5')).toBeVisible()
    post.mockResolvedValueOnce({ data: { message: 'error' } })
    fireEvent.click(dialog.getByRole('button', { name: '确认付款' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(post).toHaveBeenLastCalledWith(
      '/api/user/pay',
      {
        amount: 5,
        payment_method: 'alipay',
        quoted_money: '5.00',
      },
      expect.anything()
    )
  }
)

it.each([true, false])(
  'uses the confirmed account unit for subscription balance and history (top-up config failed: %s)',
  async (failed) => {
    setUsdAccountCurrency()
    const items = ['epay', 'bepusdt', 'stripe', '', '', 'epay', 'bepusdt'].map(
      (provider, id) => ({
        id,
        trade_no: `order-${id}`,
        payment_provider: provider,
        payment_method: [
          'alipay',
          'usdt.trc20',
          'stripe',
          'alipay',
          'alipay',
          'alipay',
          'usdt.erc20',
        ][id],
        amount: id === 4 ? 0 : 5,
        money: 4.8,
        ...(id >= 5 ? { amount_currency: 'USD', amount: 1, money: 6.71 } : {}),
        status: id === 1 ? 'pending' : 'success',
        create_time: 1700000000,
      })
    )
    await renderWallet(null, {
      info: cnyRate,
      plan: true,
      responses: {
        ...(failed ? { '/api/user/topup/info': null } : {}),
        '/api/user/self': { quota: 5_000_000 },
        '/api/user/topup/self?p=1&page_size=10': { items, total: items.length },
      },
    })
    expect(await screen.findByText('¥10.00')).toBeVisible()
    expect(screen.getByText('$1.49')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '立即订阅' }))
    const subscription = await screen.findByRole('dialog')
    expect(
      within(subscription).getByRole('button', { name: '使用余额支付' })
    ).toBeEnabled()
    fireEvent.keyDown(subscription, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '订单历史' }))
    const history = within(await screen.findByRole('dialog'))
    await history.findByText('order-0')
    expect(history.getAllByText('$0.7453')).toHaveLength(3)
    expect(history.getAllByText('¥4.8')).toHaveLength(3)
    expect(history.getAllByText('$1')).toHaveLength(2)
    expect(history.getAllByText('¥6.71')).toHaveLength(2)
    expect(history.getByText('$5')).toBeVisible()
    expect(history.getByText('$0')).toBeVisible()
  }
)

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
