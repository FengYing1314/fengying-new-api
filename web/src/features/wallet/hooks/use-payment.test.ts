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
import { act, renderHook } from '@testing-library/react'
import i18next from 'i18next'
import { afterEach, describe, expect, test, vi } from 'vitest'

import zh from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'

import { PAYMENT_TYPES } from '../constants'
import { requestPaymentAmount, usePayment } from './use-payment'

afterEach(() => {
  vi.restoreAllMocks()
})

test('shows the translated wallet limit and clears it when a new quote succeeds', async () => {
  const previousLanguage = i18next.language
  i18next.addResourceBundle('zh', 'translation', zh.translation)
  await i18next.changeLanguage('zh')
  try {
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValueOnce({
        data: { message: 'error', message_key: 'Top-up quota limit exceeded' },
      })
      .mockResolvedValueOnce({ data: { message: 'success', data: '5.00' } })
    const { result } = renderHook(() => usePayment())
    await act(async () => {
      expect(await result.current.calculatePaymentAmount(20, 'alipay')).toBe(0)
    })
    expect(result.current.quoteError).toBe('充值后钱包余额将超出上限，无法充值')
    await act(async () => {
      expect(await result.current.calculatePaymentAmount(5, 'alipay')).toBe(5)
    })
    expect(result.current.quoteError).toBeUndefined()
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/api/user/amount',
      '/api/user/amount',
    ])
  } finally {
    await i18next.changeLanguage(previousLanguage)
    i18next.removeResourceBundle('zh', 'translation')
  }
})

describe('payment amount routing', () => {
  test('uses the dedicated Waffo amount calculator', async () => {
    const calls: string[] = []
    const { amount } = await requestPaymentAmount(120, PAYMENT_TYPES.WAFFO, {
      regular: async () => {
        calls.push('regular')
        return { success: true, data: '1' }
      },
      stripe: async () => {
        calls.push('stripe')
        return { success: true, data: '2' }
      },
      waffo: async (request) => {
        calls.push(`waffo:${request.amount}`)
        return { success: true, data: '18.75' }
      },
      waffoPancake: async () => {
        calls.push('pancake')
        return { success: true, data: '4' }
      },
    })

    expect(amount).toBe(18.75)
    expect(calls).toEqual(['waffo:120'])
  })

  test('returns zero for a failed amount response', async () => {
    const { amount } = await requestPaymentAmount(5, 'alipay', {
      regular: async () => ({ success: false, data: '6.50' }),
      stripe: async () => ({ success: true, data: '0' }),
      waffo: async () => ({ success: true, data: '0' }),
      waffoPancake: async () => ({ success: true, data: '0' }),
    })

    expect(amount).toBe(0)
  })

  test.each([
    { data: 'not-a-number', expected: 0 },
    { data: '6.5garbage', expected: 0 },
    { data: '0x20', expected: 0 },
    { data: '0.001', expected: 0 },
    { data: '0', expected: 0 },
    { data: '-1', expected: 0 },
    { data: '6.50', expected: 6.5 },
  ])(
    'accepts only a complete positive quote ($data)',
    async ({ data, expected }) => {
      const { amount } = await requestPaymentAmount(5, 'alipay', {
        regular: async () => ({ success: true, data }),
        stripe: async () => ({ success: true, data: '0' }),
        waffo: async () => ({ success: true, data: '0' }),
        waffoPancake: async () => ({ success: true, data: '0' }),
      })

      expect(amount).toBe(expected)
    }
  )
})

test('passes the confirmed Epay quote to the payment request', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: undefined },
  } as never)
  const { result } = renderHook(() => usePayment())

  await act(async () => {
    await result.current.processPayment(5, 'alipay', '6.50')
  })

  expect(post).toHaveBeenCalledWith(
    '/api/user/pay',
    { amount: 5, payment_method: 'alipay', quoted_money: '6.50' },
    expect.anything()
  )
})

test('ignores an older amount response after a newer calculation starts', async () => {
  let resolveFirst:
    | ((value: { data: { success: boolean; data: string } }) => void)
    | undefined
  let resolveSecond:
    | ((value: { data: { success: boolean; data: string } }) => void)
    | undefined
  const post = vi.spyOn(api, 'post').mockImplementation(
    (_url, body) =>
      new Promise((resolve) => {
        if ((body as { amount: number }).amount === 1) {
          resolveFirst = resolve as typeof resolveFirst
        } else {
          resolveSecond = resolve as typeof resolveSecond
        }
      }) as never
  )
  const { result } = renderHook(() => usePayment())

  let first!: Promise<number>
  let second!: Promise<number>
  await act(() => {
    first = result.current.calculatePaymentAmount(1, 'alipay')
    second = result.current.calculatePaymentAmount(2, 'alipay')
  })
  await act(async () => {
    resolveFirst?.({ data: { success: false, data: 'error' } })
    expect(await first).toBe(0)
  })
  expect(result.current.calculating).toBe(true)
  expect(result.current.quoteError).toBeUndefined()

  await act(async () => {
    resolveSecond?.({ data: { success: true, data: '8.00' } })
    expect(await second).toBe(8)
  })

  expect(result.current.amount).toBe(8)
  expect(post).toHaveBeenCalledTimes(2)
})
