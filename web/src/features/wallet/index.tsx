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
import { useQueryClient } from '@tanstack/react-query'
import {
  useState,
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { getSelf } from '@/lib/api'
import { getCnyAccountRate } from '@/lib/currency'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { AffiliateRewardsCard } from './components/affiliate-rewards-card'
import { BillingHistoryDialog } from './components/dialogs/billing-history-dialog'
import { CreemConfirmDialog } from './components/dialogs/creem-confirm-dialog'
import { PaymentConfirmDialog } from './components/dialogs/payment-confirm-dialog'
import { TransferDialog } from './components/dialogs/transfer-dialog'
import { RechargeFormCard } from './components/recharge-form-card'
import { SubscriptionPlansCard } from './components/subscription-plans-card'
import { WalletStatsCard } from './components/wallet-stats-card'
import { PAYMENT_TYPES } from './constants'
import {
  useTopupInfo,
  usePayment,
  useAffiliate,
  useRedemption,
  useCreemPayment,
  useWaffoPayment,
  useWaffoPancakePayment,
} from './hooks'
import {
  getDefaultPaymentType,
  getMinTopupAmount,
  dispatchSelectedPayment,
  formatCurrency,
  isBepusdtPayment,
} from './lib'
import type {
  UserWalletData,
  PaymentMethod,
  PresetAmount,
  CreemProduct,
  WaffoPayMethod,
} from './types'

interface WalletProps {
  initialShowHistory?: boolean
}

export function Wallet(props: WalletProps) {
  const { t } = useTranslation()
  const [user, setUser] = useState<UserWalletData | null>(null)
  const [userLoading, setUserLoading] = useState(true)
  const [topupAmount, setTopupAmount] = useState(0)
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null)
  const [pendingPayment, setPendingPayment] = useState<{
    method: PaymentMethod
    waffoIndex: number | null
  }>()
  const [transferDialogOpen, setTransferDialogOpen] = useState(false)
  const [billingDialogOpen, setBillingDialogOpen] = useState(() =>
    Boolean(props.initialShowHistory)
  )
  const [redemptionCode, setRedemptionCode] = useState('')
  const [creemDialogOpen, setCreemDialogOpen] = useState(false)
  const [selectedCreemProduct, setSelectedCreemProduct] =
    useState<CreemProduct | null>(null)
  const [showSubscriptionPanel, setShowSubscriptionPanel] = useState(true)

  const queryClient = useQueryClient()
  const { status, loading: statusLoading } = useStatus()
  const { currency } = useSystemConfig()
  const tokenMode = currency.quotaDisplayType === 'TOKENS'
  const unitsPerUSD =
    tokenMode && currency.quotaPerUnit > 0 ? currency.quotaPerUnit : 1
  const {
    topupInfo,
    presetAmounts,
    loading: topupLoading,
    refetch: refetchTopup,
  } = useTopupInfo(unitsPerUSD)
  // 充值配置不可用时，仍可用已确认的账户单位展示余额、套餐和历史。
  const statusRate = getCnyAccountRate(Number(status?.quota_per_unit))
  const cnyPerUsd = topupInfo ? topupInfo.cny_per_usd : statusRate
  const usdTopup = topupInfo?.amount_currency === 'USD'
  const inconsistent =
    !topupLoading &&
    !statusLoading &&
    ((usdTopup && !cnyPerUsd) ||
      cnyPerUsd !== statusRate ||
      cnyPerUsd !== getCnyAccountRate(currency.quotaPerUnit))
  const configLoading = topupLoading || statusLoading || inconsistent
  const [statusChecked, setStatusChecked] = useState(false)
  useEffect(() => {
    if (!inconsistent) return
    let active = true
    void queryClient
      .refetchQueries(
        { queryKey: STATUS_QUERY_KEY, exact: true },
        { cancelRefetch: false }
      )
      .then(() => {
        if (active) setStatusChecked(true)
      })
    return () => {
      active = false
    }
  }, [inconsistent, queryClient])
  const effectiveUsdExchangeRate =
    tokenMode || currency.quotaDisplayType === 'USD'
      ? 1
      : currency.usdExchangeRate || 1
  const {
    amount: paymentAmount,
    cnyQuote,
    belowUsdtMinimum,
    setAmount: setPaymentAmount,
    quoteError,
    calculating,
    processing,
    calculatePaymentAmount,
    processPayment,
  } = usePayment(topupInfo?.cny_per_usd, usdTopup)
  const {
    affiliateLink,
    loading: affiliateLoading,
    transferQuota,
    transferring,
  } = useAffiliate()
  const { redeeming, redeemCode } = useRedemption()
  const { processing: creemProcessing, processCreemPayment } = useCreemPayment()
  const { processing: waffoProcessing, processWaffoPayment } = useWaffoPayment()
  const { processing: pancakeProcessing, processWaffoPancakePayment } =
    useWaffoPancakePayment()

  // Fetch and refresh user data
  const fetchUser = useCallback(async () => {
    try {
      setUserLoading(true)
      const response = await getSelf()
      if (response.success && response.data) {
        setUser(response.data as UserWalletData)
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to fetch user data:', error)
    } finally {
      setUserLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void fetchUser()
    })
    return () => {
      active = false
    }
  }, [fetchUser])

  const previousShowHistoryRef = useRef(props.initialShowHistory)
  useEffect(() => {
    const changedToTrue =
      props.initialShowHistory && !previousShowHistoryRef.current
    previousShowHistoryRef.current = props.initialShowHistory
    if (!props.initialShowHistory) return

    window.history.replaceState({}, '', window.location.pathname)
    if (!changedToTrue) return

    let active = true
    queueMicrotask(() => {
      if (active) setBillingDialogOpen(true)
    })
    return () => {
      active = false
    }
  }, [props.initialShowHistory])

  // 充值单位变化时旧金额及确认失效。询价 hook 只接收最后一次请求的结果。
  const initializedUnit = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (configLoading) {
      initializedUnit.current = null
      return
    }
    const unit = `${unitsPerUSD}:${cnyPerUsd ?? ''}:${usdTopup}`
    if (!topupInfo || initializedUnit.current === unit) return
    initializedUnit.current = unit
    const minimum = getMinTopupAmount(topupInfo)
    setPendingPayment(undefined)
    setSelectedPreset(null)
    setTopupAmount(minimum)
    void calculatePaymentAmount(
      minimum,
      getDefaultPaymentType(topupInfo, minimum)
    )
  }, [
    topupInfo,
    unitsPerUSD,
    cnyPerUsd,
    usdTopup,
    configLoading,
    calculatePaymentAmount,
  ])

  // 预询只更新价格，用户明确选择支付方式后才能打开确认框。
  const updateTopupAmount = (amount: number, preset: number | null) => {
    setPendingPayment(undefined)
    setTopupAmount(amount)
    setSelectedPreset(preset)
    void calculatePaymentAmount(
      amount,
      getDefaultPaymentType(topupInfo, amount)
    )
  }

  const handleSelectPreset = (preset: PresetAmount) =>
    updateTopupAmount(preset.value, preset.value)

  const handleTopupAmountChange = (amount: number) =>
    updateTopupAmount(amount, null)

  const handlePaymentMethodSelect = (
    method: PaymentMethod,
    waffoIndex: number | null = null
  ) => {
    setPendingPayment({ method, waffoIndex })
    void calculatePaymentAmount(topupAmount, method.type)
  }

  const submitting = processing || waffoProcessing || pancakeProcessing
  const canConfirm =
    !configLoading &&
    !calculating &&
    paymentAmount > 0 &&
    !(belowUsdtMinimum && isBepusdtPayment(pendingPayment?.method.type))
  const estimatedBalance =
    usdTopup &&
    cnyQuote &&
    canConfirm &&
    !userLoading &&
    user &&
    Number.isSafeInteger(user.quota)
      ? `$${formatCurrency(user.quota / currency.quotaPerUnit + topupAmount, 4)}`
      : undefined
  let paymentLoading: string | null = null
  if (pendingPayment && calculating) {
    paymentLoading =
      pendingPayment.waffoIndex === null
        ? pendingPayment.method.type
        : `waffo-${pendingPayment.waffoIndex}`
  }

  const handlePaymentConfirm = async () => {
    if (!pendingPayment || !canConfirm || submitting) return

    const success = await dispatchSelectedPayment(
      pendingPayment.method,
      topupAmount,
      pendingPayment.waffoIndex,
      {
        regular: processPayment,
        waffo: processWaffoPayment,
        waffoPancake: processWaffoPancakePayment,
      },
      paymentAmount.toFixed(2)
    )

    setPendingPayment(undefined)
    if (!success) {
      setPaymentAmount(0)
      return
    }
    await fetchUser()
  }

  // Handle redemption
  const handleRedeem = async () => {
    if (!redemptionCode) return

    const success = await redeemCode(redemptionCode)
    if (success) {
      setRedemptionCode('')
      await fetchUser()
    }
  }

  // Handle transfer
  const handleTransfer = async (amount: number) => {
    const success = await transferQuota(amount)
    if (success) {
      await fetchUser()
    }
    return success
  }

  // Handle Creem product selection
  const handleCreemProductSelect = (product: CreemProduct) => {
    setSelectedCreemProduct(product)
    setCreemDialogOpen(true)
  }

  // Handle Creem payment confirmation
  const handleCreemConfirm = async () => {
    if (!selectedCreemProduct) return

    const success = await processCreemPayment(selectedCreemProduct.productId)
    if (success) {
      setCreemDialogOpen(false)
      setSelectedCreemProduct(null)
      await fetchUser()
    }
  }

  const handleWaffoMethodSelect = (method: WaffoPayMethod, index: number) =>
    handlePaymentMethodSelect(
      { name: method.name, type: PAYMENT_TYPES.WAFFO, icon: method.icon },
      index
    )

  const handleSubscriptionAvailabilityChange = useCallback(
    (available: boolean) => {
      setShowSubscriptionPanel(available)
    },
    []
  )

  if (inconsistent && statusChecked) {
    return (
      <ErrorState
        title={t(
          'Top-up settings changed. Refresh the page and confirm again.'
        )}
        onRetry={() => {
          setStatusChecked(false)
          void refetchTopup()
        }}
      />
    )
  }

  return (
    <>
      <SectionPageLayout>
        <SectionPageLayout.Title>{t('Wallet')}</SectionPageLayout.Title>
        <SectionPageLayout.Content>
          <div className='mx-auto flex w-full max-w-7xl flex-col gap-4 sm:gap-5'>
            <WalletStatsCard
              user={user}
              loading={userLoading || configLoading}
            />

            <div
              className={
                showSubscriptionPanel
                  ? 'grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)] xl:items-start'
                  : 'grid gap-4'
              }
            >
              <div id='wallet-add-funds' className='scroll-mt-4'>
                <RechargeFormCard
                  topupInfo={topupInfo}
                  presetAmounts={presetAmounts}
                  selectedPreset={selectedPreset}
                  onSelectPreset={handleSelectPreset}
                  topupAmount={topupAmount}
                  onTopupAmountChange={handleTopupAmountChange}
                  paymentAmount={paymentAmount}
                  estimatedBalance={estimatedBalance}
                  cnyQuote={cnyQuote}
                  belowUsdtMinimum={belowUsdtMinimum}
                  quoteError={quoteError}
                  calculating={calculating}
                  onPaymentMethodSelect={handlePaymentMethodSelect}
                  paymentLoading={paymentLoading}
                  redemptionCode={redemptionCode}
                  onRedemptionCodeChange={setRedemptionCode}
                  onRedeem={handleRedeem}
                  redeeming={redeeming}
                  topupLink={topupInfo?.topup_link}
                  loading={configLoading}
                  priceRatio={((status?.price as number) || 1) / unitsPerUSD}
                  usdExchangeRate={effectiveUsdExchangeRate}
                  onOpenBilling={() => setBillingDialogOpen(true)}
                  creemProducts={topupInfo?.creem_products}
                  enableCreemTopup={topupInfo?.enable_creem_topup}
                  onCreemProductSelect={handleCreemProductSelect}
                  enableWaffoTopup={topupInfo?.enable_waffo_topup}
                  waffoPayMethods={topupInfo?.waffo_pay_methods}
                  waffoMinTopup={topupInfo?.waffo_min_topup}
                  onWaffoMethodSelect={handleWaffoMethodSelect}
                  enableWaffoPancakeTopup={
                    topupInfo?.enable_waffo_pancake_topup
                  }
                />
              </div>

              <SubscriptionPlansCard
                topupInfo={topupInfo}
                cnyPerUsd={cnyPerUsd}
                configLoading={configLoading}
                onAvailabilityChange={handleSubscriptionAvailabilityChange}
                userQuota={user?.quota}
                onPurchaseSuccess={fetchUser}
              />
            </div>

            <AffiliateRewardsCard
              user={user}
              affiliateLink={affiliateLink}
              onTransfer={() => setTransferDialogOpen(true)}
              complianceConfirmed={
                topupInfo?.payment_compliance_confirmed !== false
              }
              loading={affiliateLoading || configLoading}
            />
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <PaymentConfirmDialog
        open={!!pendingPayment && canConfirm}
        onOpenChange={(open) => {
          if (!open && !submitting) setPendingPayment(undefined)
        }}
        onConfirm={handlePaymentConfirm}
        topupAmount={topupAmount}
        paymentAmount={paymentAmount}
        paymentMethod={pendingPayment?.method}
        calculating={calculating}
        processing={submitting}
        discountRate={topupInfo?.discount?.[topupAmount]}
        cnyPerUsd={cnyQuote ? cnyPerUsd : undefined}
        usdTopup={usdTopup && cnyQuote}
        estimatedBalance={estimatedBalance}
        usdExchangeRate={effectiveUsdExchangeRate}
      />

      <TransferDialog
        open={transferDialogOpen && !configLoading}
        onOpenChange={setTransferDialogOpen}
        onConfirm={handleTransfer}
        availableQuota={user?.aff_quota ?? 0}
        cnyPerUsd={cnyPerUsd}
        transferring={transferring}
      />

      <BillingHistoryDialog
        open={billingDialogOpen}
        onOpenChange={setBillingDialogOpen}
        cnyPerUsd={cnyPerUsd}
        configLoading={configLoading}
      />

      <CreemConfirmDialog
        open={creemDialogOpen && !configLoading}
        onOpenChange={setCreemDialogOpen}
        onConfirm={handleCreemConfirm}
        product={selectedCreemProduct}
        processing={creemProcessing}
      />
    </>
  )
}
