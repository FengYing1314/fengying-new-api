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
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  formatCurrencyFromUSD,
  formatLocalCurrencyAmount,
  getCurrencyDisplay,
} from '@/lib/currency'

import { DEFAULT_DISCOUNT_RATE, PAYMENT_TYPES } from '../../constants'
import {
  formatCnyCredit,
  formatCurrency,
  getDiscountLabel,
  getPaymentIcon,
  isBepusdtPayment,
} from '../../lib'
import type { PaymentMethod } from '../../types'

interface PaymentConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  topupAmount: number
  paymentAmount: number
  paymentMethod: PaymentMethod | undefined
  calculating: boolean
  processing: boolean
  discountRate?: number
  usdExchangeRate?: number
  cnyPerUsd?: number
  usdTopup?: boolean
  estimatedBalance?: string
}

export function PaymentConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  topupAmount,
  paymentAmount,
  paymentMethod,
  calculating,
  processing,
  discountRate = DEFAULT_DISCOUNT_RATE,
  usdExchangeRate = 1,
  cnyPerUsd,
  usdTopup,
  estimatedBalance,
}: PaymentConfirmDialogProps) {
  const { t } = useTranslation()
  const isUsdt = isBepusdtPayment(paymentMethod?.type)
  const isCnyQuote =
    !!cnyPerUsd || isUsdt || paymentMethod?.type === PAYMENT_TYPES.ALIPAY
  let paymentLabel = isCnyQuote ? t('Actual payment (CNY)') : t('You Pay')
  if (isUsdt) paymentLabel = t('Order amount (CNY)')
  const hasValidPaymentAmount =
    Number.isFinite(paymentAmount) && paymentAmount > 0
  const hasDiscount =
    discountRate > 0 && discountRate < 1 && hasValidPaymentAmount
  const { meta } = getCurrencyDisplay()
  // 旧版 TOKENS 请求已是原始额度，按完整的美元单位入账。
  const creditedUSD =
    meta.kind === 'tokens'
      ? Math.floor(topupAmount / meta.quotaPerUnit)
      : topupAmount
  const amountOptions = { digitsLarge: 2, digitsSmall: 2, abbreviate: false }
  let credit: string
  if (usdTopup) credit = `$${formatCurrency(topupAmount)}`
  else if (cnyPerUsd) credit = formatCnyCredit(topupAmount, cnyPerUsd)
  else credit = formatCurrencyFromUSD(creditedUSD, amountOptions)

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className='max-sm:w-[calc(100vw-1.5rem)] sm:max-w-md'>
        <AlertDialogHeader>
          <AlertDialogTitle className='text-xl font-semibold'>
            {t('Confirm Payment')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isUsdt
              ? t('Use the network and exact USDT amount shown at checkout.')
              : t('Review your payment details')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className='space-y-3 py-3 sm:space-y-4 sm:py-4'>
          <div className='flex items-center justify-between'>
            <span className='text-muted-foreground text-sm'>
              {isCnyQuote ? t('Site credit') : t('Topup Amount')}
            </span>
            <span className='text-lg font-semibold'>
              {isCnyQuote
                ? credit
                : formatLocalCurrencyAmount(
                    topupAmount * usdExchangeRate,
                    amountOptions
                  )}
            </span>
          </div>

          <div className='flex items-center justify-between'>
            <span className='text-muted-foreground text-sm'>
              {paymentLabel}
            </span>
            {calculating ? (
              <Skeleton className='h-6 w-24' />
            ) : (
              <div className='flex items-baseline gap-2'>
                <span className='text-2xl font-semibold'>
                  {isCnyQuote && '¥'}
                  {formatCurrency(paymentAmount)}
                </span>
                {hasDiscount && (
                  <span className='text-sm text-green-600'>
                    {getDiscountLabel(discountRate, t)}
                  </span>
                )}
              </div>
            )}
          </div>

          {estimatedBalance && (
            <div className='flex items-center justify-between gap-3 text-sm'>
              <span className='text-muted-foreground'>
                {t('Estimated balance after top-up')}
              </span>
              <span className='font-medium tabular-nums'>
                {estimatedBalance}
              </span>
            </div>
          )}

          <div className='border-t pt-4'>
            <div className='flex items-center justify-between'>
              <span className='text-muted-foreground text-sm'>
                {t('Payment Method')}
              </span>
              <div className='flex items-center gap-2'>
                {getPaymentIcon(
                  paymentMethod?.type,
                  'h-4 w-4',
                  paymentMethod?.icon,
                  paymentMethod?.name
                )}
                <span className='font-medium'>{paymentMethod?.name}</span>
              </div>
            </div>
          </div>
        </div>

        <AlertDialogFooter className='grid grid-cols-2 gap-2 sm:flex'>
          <AlertDialogCancel disabled={processing}>
            {t('Cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            disabled={processing || calculating || !hasValidPaymentAmount}
          >
            {processing && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
            {t('Confirm Payment')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
