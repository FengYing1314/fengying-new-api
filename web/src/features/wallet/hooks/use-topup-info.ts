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
import { useState, useEffect, useCallback, useMemo } from 'react'

import { handleServerError } from '@/lib/handle-server-error'

import { getTopupInfo } from '../api'
import {
  generatePresetAmounts,
  mergePresetAmounts,
  getMinTopupAmount,
  isBepusdtPayment,
} from '../lib'
import type {
  TopupInfo,
  CreemProduct,
  PaymentMethod,
  WaffoPayMethod,
} from '../types'

// ============================================================================
// Topup Info Hook
// ============================================================================

function parseJsonArray(data: unknown): unknown[] {
  if (Array.isArray(data)) {
    return data
  }

  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  return []
}

function parsePaymentMethods(
  info: TopupInfo,
  unitsPerUSD: number,
  onlineMinimum: number
): PaymentMethod[] {
  return parseJsonArray(info.pay_methods)
    .filter(
      (item): item is Record<string, unknown> =>
        !!item && typeof item === 'object'
    )
    .map((item) => {
      const rawMinTopup = Number(item.min_topup)
      const declared = Number.isFinite(rawMinTopup) ? rawMinTopup : 0
      const type = typeof item.type === 'string' ? item.type : ''
      // 易支付用本站充值单位，Stripe 以美元配置，Pancake 使用请求单位。
      let minimum = Math.max(declared, onlineMinimum)
      if (type === 'stripe') {
        minimum = Math.max(declared, info.stripe_min_topup) * unitsPerUSD
      } else if (type === 'waffo_pancake') {
        minimum = Math.max(declared, info.waffo_pancake_min_topup || 0)
      }

      return {
        name: typeof item.name === 'string' ? item.name : '',
        type,
        color: typeof item.color === 'string' ? item.color : undefined,
        icon: typeof item.icon === 'string' ? item.icon : undefined,
        min_topup: minimum,
      }
    })
    .filter(
      (item) =>
        item.name &&
        item.type &&
        item.type !== 'waffo' &&
        !isBepusdtPayment(item.type)
    )
}

function parseWaffoPayMethods(data: unknown): WaffoPayMethod[] {
  return parseJsonArray(data)
    .filter(
      (item): item is Record<string, unknown> =>
        !!item && typeof item === 'object'
    )
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name : '',
      icon: typeof item.icon === 'string' ? item.icon : undefined,
      payMethodType:
        typeof item.payMethodType === 'string' ? item.payMethodType : undefined,
      payMethodName:
        typeof item.payMethodName === 'string' ? item.payMethodName : undefined,
    }))
    .filter((item) => item.name)
}

function parseCreemProducts(data: unknown): CreemProduct[] {
  return parseJsonArray(data)
    .filter(
      (item): item is Record<string, unknown> =>
        !!item && typeof item === 'object'
    )
    .map((item) => {
      const currency: CreemProduct['currency'] =
        item.currency === 'EUR' ? 'EUR' : 'USD'

      return {
        name: typeof item.name === 'string' ? item.name : '',
        productId: typeof item.productId === 'string' ? item.productId : '',
        price: Number(item.price) || 0,
        quota: Number(item.quota) || 0,
        currency,
      }
    })
    .filter((item) => item.name && item.productId)
}

function parseAmountOptions(data: unknown): number[] {
  return parseJsonArray(data)
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item) && item > 0)
}

function parseDiscountMap(data: unknown): Record<number, number> {
  if (!data) {
    return {}
  }

  let parsedData = data

  if (typeof data === 'string') {
    try {
      parsedData = JSON.parse(data)
    } catch {
      return {}
    }
  }

  if (
    !parsedData ||
    typeof parsedData !== 'object' ||
    Array.isArray(parsedData)
  ) {
    return {}
  }

  return Object.entries(parsedData).reduce<Record<number, number>>(
    (result, [key, value]) => {
      const numericKey = Number(key)
      const numericValue = Number(value)

      if (Number.isFinite(numericKey) && Number.isFinite(numericValue)) {
        result[numericKey] = numericValue
      }

      return result
    },
    {}
  )
}

export function useTopupInfo(unitsPerUSD: number) {
  const [raw, setRaw] = useState<TopupInfo | null>(null)
  const [loading, setLoading] = useState(true)

  // 只请求一次原始配置，站点单位更新后按最新值重算，避免旧请求覆盖。
  const topupInfo = useMemo(() => {
    if (!raw) return null
    const rate = raw.cny_per_usd ?? 0
    const cnyPerUsd = Number.isFinite(rate) && rate > 0 ? rate : undefined
    const onlineUnit = cnyPerUsd ? 1 : unitsPerUSD
    const onlineMinimum = raw.min_topup * onlineUnit
    return {
      ...raw,
      cny_per_usd: cnyPerUsd,
      min_topup: onlineMinimum,
      bepusdt_min_topup: (raw.bepusdt_min_topup ?? 0) * onlineUnit,
      stripe_min_topup: raw.stripe_min_topup * unitsPerUSD,
      pay_methods: parsePaymentMethods(raw, unitsPerUSD, onlineMinimum),
      amount_options: parseAmountOptions(raw.amount_options),
      discount: parseDiscountMap(raw.discount),
      creem_products: parseCreemProducts(raw.creem_products),
      waffo_pay_methods: parseWaffoPayMethods(raw.waffo_pay_methods),
    }
  }, [raw, unitsPerUSD])

  const presetAmounts = useMemo(() => {
    if (!topupInfo) return []
    const minimum = getMinTopupAmount(topupInfo)
    const presets = topupInfo.amount_options.filter((value) =>
      topupInfo.cny_per_usd
        ? Number.isSafeInteger(value) && value >= minimum
        : unitsPerUSD === 1 || value >= minimum
    )
    return presets.length
      ? mergePresetAmounts(presets, topupInfo.discount)
      : generatePresetAmounts(minimum)
  }, [topupInfo, unitsPerUSD])

  const fetchTopupInfo = useCallback(async () => {
    try {
      setLoading(true)

      const response = await getTopupInfo()

      if (!response.success || !response.data) {
        handleServerError(response)
        return
      }

      setRaw(response.data)
    } catch (err) {
      handleServerError(err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    queueMicrotask(() => {
      if (!cancelled) void fetchTopupInfo()
    })

    return () => {
      cancelled = true
    }
  }, [fetchTopupInfo])

  return {
    topupInfo,
    presetAmounts,
    loading,
    refetch: fetchTopupInfo,
  }
}
