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
import i18next from 'i18next'
import { useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'

import {
  calculateAmount,
  calculateStripeAmount,
  calculateWaffoAmount,
  calculateWaffoPancakeAmount,
  requestBepusdtPayment,
  requestPayment,
  requestStripePayment,
  isApiSuccess,
} from '../api'
import { BEPUSDT_MIN_CNY } from '../constants'
import {
  getPaymentErrorTranslation,
  isBepusdtPayment,
  isStripePayment,
  isWaffoPayment,
  isWaffoPancakePayment,
  submitPaymentForm,
} from '../lib'
import type { AmountRequest, AmountResponse } from '../types'

// ============================================================================
// Payment Hook
// ============================================================================

type AmountCalculator = (request: AmountRequest) => Promise<AmountResponse>

export interface PaymentAmountCalculators {
  regular: AmountCalculator
  stripe: AmountCalculator
  waffo: AmountCalculator
  waffoPancake: AmountCalculator
}

const defaultPaymentAmountCalculators: PaymentAmountCalculators = {
  regular: calculateAmount,
  stripe: calculateStripeAmount,
  waffo: calculateWaffoAmount,
  waffoPancake: calculateWaffoPancakeAmount,
}

export async function requestPaymentAmount(
  topupAmount: number,
  paymentType: string,
  calculators: PaymentAmountCalculators = defaultPaymentAmountCalculators,
  usdTopup = false
): Promise<{ amount: number; error?: AmountResponse; regular?: boolean }> {
  let calculator = calculators.regular
  if (isStripePayment(paymentType)) {
    calculator = calculators.stripe
  } else if (isWaffoPayment(paymentType)) {
    calculator = calculators.waffo
  } else if (isWaffoPancakePayment(paymentType)) {
    calculator = calculators.waffoPancake
  }

  const request: AmountRequest = { amount: topupAmount }
  if (usdTopup) {
    if (!Number.isSafeInteger(topupAmount) || topupAmount < 1) {
      return { amount: 0 }
    }
    if (calculator === calculators.regular) request.amount_currency = 'USD'
  }
  const response = await calculator(request)
  if (
    !isApiSuccess(response) ||
    typeof response.data !== 'string' ||
    !/^\d+(?:\.\d{1,2})?$/.test(response.data)
  ) {
    return { amount: 0, error: response }
  }
  // 旧服务端会忽略美元请求字段，并返回人民币面额的报价。
  if (
    request.amount_currency === 'USD' &&
    (response.amount_currency !== 'USD' || response.payment_currency !== 'CNY')
  ) {
    return {
      amount: 0,
      error: {
        message_key:
          'Top-up settings changed. Refresh the page and confirm again.',
      },
    }
  }
  const amount = Number(response.data)
  return Number.isFinite(amount) && amount > 0
    ? { amount, regular: calculator === calculators.regular }
    : { amount: 0, error: {} }
}

export function usePayment(cnyPerUsd?: number, usdTopup = false) {
  const [amount, setAmount] = useState<number>(0)
  const [cnyQuote, setCnyQuote] = useState(false)
  const [quoteError, setQuoteError] = useState<AmountResponse>()
  const [calculating, setCalculating] = useState(false)
  const [processing, setProcessing] = useState(false)
  const calculationRequestRef = useRef(0)

  // Calculate payment amount
  const calculatePaymentAmount = useCallback(
    async (topupAmount: number, paymentType: string) => {
      const requestId = ++calculationRequestRef.current
      setCalculating(true)
      setAmount(0)
      setQuoteError(undefined)
      try {
        const quote = await requestPaymentAmount(
          topupAmount,
          paymentType,
          defaultPaymentAmountCalculators,
          usdTopup
        )
        if (requestId !== calculationRequestRef.current) return 0
        setAmount(quote.amount)
        setCnyQuote(quote.regular === true)
        setQuoteError(quote.error)
        return quote.amount
      } catch {
        if (requestId !== calculationRequestRef.current) return 0
        setQuoteError({})
        return 0
      } finally {
        if (requestId === calculationRequestRef.current) {
          setCalculating(false)
        }
      }
    },
    [usdTopup]
  )

  // Process payment
  const processPayment = useCallback(
    async (topupAmount: number, paymentType: string, quotedMoney?: string) => {
      try {
        setProcessing(true)
        const quoteUnits = {
          ...(cnyPerUsd ? { cny_per_usd: cnyPerUsd } : {}),
          ...(usdTopup ? { amount_currency: 'USD' as const } : {}),
        }

        if (isBepusdtPayment(paymentType)) {
          if (
            !quotedMoney ||
            !/^\d+\.\d{2}$/.test(quotedMoney) ||
            Number(quotedMoney) < BEPUSDT_MIN_CNY ||
            !Number.isSafeInteger(topupAmount) ||
            topupAmount <= 0
          ) {
            toast.error(i18next.t('Payment request failed'))
            return false
          }
          const order = await requestBepusdtPayment({
            amount: topupAmount,
            payment_method: paymentType,
            quoted_money: quotedMoney,
            ...quoteUnits,
          })
          if (order.message !== 'success' || order.success === false) {
            handleServerError(order, i18next.t('Payment request failed'))
            return false
          }
          const url = order.data?.pay_link
          if (
            typeof url !== 'string' ||
            !/^https:\/\/pay\.fy-meow\.com\/pay\/checkout\/[a-zA-Z0-9]{18}$/.test(
              url
            )
          ) {
            toast.error(i18next.t('Invalid payment redirect URL'))
            return false
          }
          window.open(url, '_self')
          return true
        }

        const isStripe = isStripePayment(paymentType)
        const amount = Math.floor(topupAmount)

        const response = isStripe
          ? await requestStripePayment({
              amount,
              payment_method: 'stripe',
            })
          : await requestPayment({
              amount,
              payment_method: paymentType,
              ...(quotedMoney ? { quoted_money: quotedMoney } : {}),
              ...quoteUnits,
            })

        if (!isApiSuccess(response)) {
          handleServerError(response, i18next.t('Payment request failed'))
          return false
        }

        // Handle Stripe payment
        if (isStripe && response.data?.pay_link) {
          window.open(response.data.pay_link as string, '_blank')
          toast.success(i18next.t('Redirecting to payment page...'))
          return true
        }

        // Handle non-Stripe payment
        if (!isStripe && response.data) {
          const url = (response as unknown as { url?: string }).url
          if (url) {
            submitPaymentForm(url, response.data)
            toast.success(i18next.t('Redirecting to payment page...'))
            return true
          }
        }

        return false
      } catch (error) {
        handleServerError(error, i18next.t('Payment request failed'))
        return false
      } finally {
        setProcessing(false)
      }
    },
    [cnyPerUsd, usdTopup]
  )

  return {
    amount,
    cnyQuote,
    belowUsdtMinimum: cnyQuote && amount > 0 && amount < BEPUSDT_MIN_CNY,
    quoteError: quoteError
      ? (getPaymentErrorTranslation(quoteError) ??
        i18next.t('Payment request failed'))
      : undefined,
    calculating,
    processing,
    calculatePaymentAmount,
    processPayment,
    setAmount,
  }
}
