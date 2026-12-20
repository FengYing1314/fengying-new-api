package controller

import (
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/Calcium-Ion/go-epay/epay"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
)

func GetTopUpInfo(c *gin.Context) {
	complianceConfirmed := operation_setting.IsPaymentComplianceConfirmed()

	// 获取支付方式
	payMethods := operation_setting.PayMethods
	if !complianceConfirmed {
		payMethods = []map[string]string{}
	}

	// 如果启用了 Stripe 支付，添加到支付方法列表
	if isStripeTopUpEnabled() {
		// 检查是否已经包含 Stripe
		hasStripe := false
		for _, method := range payMethods {
			if method["type"] == "stripe" {
				hasStripe = true
				break
			}
		}

		if !hasStripe {
			stripeMethod := map[string]string{
				"name":      "Stripe",
				"type":      "stripe",
				"color":     "#635BFF",
				"min_topup": strconv.Itoa(setting.StripeMinTopUp),
			}
			payMethods = append(payMethods, stripeMethod)
		}
	}

	// Waffo Pancake is displayed above the standard Waffo gateway.
	enableWaffoPancake := isWaffoPancakeTopUpEnabled()
	if enableWaffoPancake {
		hasWaffoPancake := false
		for _, method := range payMethods {
			if method["type"] == model.PaymentMethodWaffoPancake {
				hasWaffoPancake = true
				break
			}
		}

		if !hasWaffoPancake {
			payMethods = append(payMethods, map[string]string{
				"name":      "Waffo Pancake",
				"type":      model.PaymentMethodWaffoPancake,
				"color":     "#F97316",
				"min_topup": strconv.Itoa(setting.WaffoPancakeMinTopUp),
			})
		}
	}

	// 如果启用了 Waffo 支付，添加到支付方法列表
	enableWaffo := isWaffoTopUpEnabled()
	if enableWaffo {
		hasWaffo := false
		for _, method := range payMethods {
			if method["type"] == model.PaymentMethodWaffo {
				hasWaffo = true
				break
			}
		}

		if !hasWaffo {
			waffoMethod := map[string]string{
				"name":      "Waffo (Global Payment)",
				"type":      model.PaymentMethodWaffo,
				"color":     "#3B82F6",
				"min_topup": strconv.Itoa(setting.WaffoMinTopUp),
			}
			payMethods = append(payMethods, waffoMethod)
		}
	}

	data := gin.H{
		"enable_online_topup":              isEpayTopUpEnabled(),
		"enable_stripe_topup":              isStripeTopUpEnabled(),
		"enable_creem_topup":               isCreemTopUpEnabled(),
		"enable_waffo_topup":               enableWaffo,
		"enable_waffo_pancake_topup":       enableWaffoPancake,
		"enable_redemption":                complianceConfirmed,
		"payment_compliance_confirmed":     complianceConfirmed,
		"payment_compliance_terms_version": operation_setting.CurrentComplianceTermsVersion,
		"waffo_pay_methods": func() any {
			if enableWaffo {
				return setting.GetWaffoPayMethods()
			}
			return nil
		}(),
		"creem_products":          setting.CreemProducts,
		"pay_methods":             payMethods,
		"min_topup":               operation_setting.MinTopUp,
		"stripe_min_topup":        setting.StripeMinTopUp,
		"waffo_min_topup":         setting.WaffoMinTopUp,
		"waffo_pancake_min_topup": setting.WaffoPancakeMinTopUp,
		"amount_options":          operation_setting.GetPaymentSetting().AmountOptions,
		"discount":                operation_setting.GetPaymentSetting().AmountDiscount,
		"topup_link":              common.TopUpLink,
	}
	if _, networks := bepusdtConfig(); len(networks) > 0 {
		data["bepusdt_trade_types"] = networks
		data["bepusdt_min_topup"] = max(5, operation_setting.MinTopUp)
	}
	if rate := operation_setting.CNYTopUpRate(); rate > 0 {
		data["cny_per_usd"] = rate
		data["amount_currency"] = "USD"
		data["min_topup"] = 1
		data["amount_options"] = []int{1, 5, 10, 20, 50, 100}
		// 旧的折扣表和渠道门槛按人民币配置，不能套用到美元档位。
		data["discount"] = map[int]float64{}
		if _, ok := data["bepusdt_trade_types"]; ok {
			data["bepusdt_min_topup"] = 1
		}
		methods := slices.Clone(payMethods)
		for i, method := range methods {
			if method["type"] == "alipay" {
				methods[i] = maps.Clone(method)
				methods[i]["min_topup"] = "1"
			}
		}
		data["pay_methods"] = methods
	}
	common.ApiSuccess(c, data)
}

type EpayRequest struct {
	AmountCurrency string  `json:"amount_currency"`
	CNYPerUSD      float64 `json:"cny_per_usd"`
	// 旧客户端可以省略，钱包提交的确认金额必须与服务端重新计算的金额完全一致。
	QuotedMoney   *string `json:"quoted_money"`
	Amount        int64   `json:"amount"`
	PaymentMethod string  `json:"payment_method"`
}

type AmountRequest struct {
	AmountCurrency string `json:"amount_currency,omitempty"`
	Amount         int64  `json:"amount"`
}

func GetEpayClient() *epay.Client {
	if operation_setting.PayAddress == "" || operation_setting.EpayId == "" {
		return nil
	}
	config := &epay.Config{
		PartnerID: operation_setting.EpayId,
		Key:       operation_setting.EpayKey,
	}
	if paymentSetting := operation_setting.GetPaymentSetting(); paymentSetting.EpaySignType == operation_setting.EpaySignTypeRSA {
		config.SignType = epay.SignTypeRSA
		config.MerchantPrivateKey = paymentSetting.EpayMerchantPrivateKey
		config.PlatformPublicKey = paymentSetting.EpayPlatformPublicKey
	} else if operation_setting.EpayKey == "" {
		return nil
	}
	withUrl, err := epay.NewClient(config, operation_setting.PayAddress)
	if err != nil {
		return nil
	}
	return withUrl
}

// 充值和订阅通知共用验签逻辑。拒绝重复参数，避免验签和结算读取不同的值。
func verifyEpayCallback(c *gin.Context) *epay.VerifyRes {
	if !isEpayWebhookEnabled() {
		return nil
	}
	client := GetEpayClient()
	if client == nil || c.Request.ParseForm() != nil {
		return nil
	}
	params := make(map[string]string, len(c.Request.Form))
	for name, values := range c.Request.Form {
		if len(values) != 1 {
			return nil
		}
		params[name] = values[0]
	}
	signType := client.Config.SignType
	if signType == "" {
		signType = epay.SignTypeMD5
	}
	if params["pid"] != client.Config.PartnerID || !strings.EqualFold(params["sign_type"], signType) {
		return nil
	}
	info, err := client.Verify(params)
	if err != nil || !info.VerifyStatus || info.ServiceTradeNo == "" || info.Type == "" {
		return nil
	}
	return info
}

func getPayMoney(amount int64, group string) float64 {
	dAmount := decimal.NewFromInt(amount)
	if rate := operation_setting.CNYTopUpRate(); rate > 0 {
		// 整数美元面额只换算一次。两条通道均以人民币分为订单精度，收币数量由网关锁定。
		return dAmount.Mul(decimal.NewFromFloat(rate)).Round(2).InexactFloat64()
	}
	dPrice := decimal.NewFromFloat(operation_setting.Price)
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		dQuotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		dAmount = dAmount.Div(dQuotaPerUnit)
	}

	topupGroupRatio := common.GetTopupGroupRatio(group)
	if topupGroupRatio == 0 {
		topupGroupRatio = 1
	}

	dTopupGroupRatio := decimal.NewFromFloat(topupGroupRatio)
	// apply optional preset discount by the original request amount (if configured), default 1.0
	discount := 1.0
	if ds, ok := operation_setting.GetPaymentSetting().AmountDiscount[int(amount)]; ok {
		if ds > 0 {
			discount = ds
		}
	}
	dDiscount := decimal.NewFromFloat(discount)

	payMoney := dAmount.Mul(dPrice).Mul(dTopupGroupRatio).Mul(dDiscount)

	return payMoney.Round(2).InexactFloat64()
}

func getMinTopup() int64 {
	return displayMinTopup(operation_setting.MinTopUp)
}

func displayMinTopup(minTopup int) int64 {
	if operation_setting.CNYTopUpRate() > 0 {
		return 1
	}
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		dMinTopup := decimal.NewFromInt(int64(minTopup))
		dQuotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		quota, err := common.WalletQuotaFromDecimalStrict(dMinTopup.Mul(dQuotaPerUnit))
		if err != nil {
			return common.MaxWalletQuota
		}
		minTopup = quota
	}
	return int64(minTopup)
}

func getTopUpQuota(amount int64) (int, error) {
	quota := decimal.NewFromInt(amount)
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		quotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		quota = decimal.NewFromInt(quota.Div(quotaPerUnit).IntPart()).Mul(quotaPerUnit)
	} else {
		quota = quota.Mul(decimal.NewFromFloat(common.QuotaPerUnit))
	}
	return common.WalletQuotaFromDecimalStrict(quota)
}

func getMaxTopUpAmount() int64 {
	if common.QuotaPerUnit <= 0 {
		return 0
	}
	quotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
	maxStoredAmount := decimal.NewFromInt(common.MaxWalletQuota).
		Div(quotaPerUnit).
		Floor()
	if operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		return maxStoredAmount.Add(decimal.NewFromInt(1)).
			Mul(quotaPerUnit).
			Ceil().
			Sub(decimal.NewFromInt(1)).
			IntPart()
	}
	return maxStoredAmount.IntPart()
}

func validateCreditedQuota(quota decimal.Decimal) (int, error) {
	value, err := common.WalletQuotaFromDecimalStrict(quota)
	if err != nil {
		return 0, common.NewMessage("Top-up quota exceeds the range the system can represent")
	}
	if value <= 0 {
		return 0, common.NewMessage("Top-up quota must be greater than 0")
	}
	return value, nil
}

func validateTopUpQuota(amount int64) (int, error) {
	quota, err := getTopUpQuota(amount)
	if err == nil && quota > 0 {
		return quota, nil
	}
	maxAmount := getMaxTopUpAmount()
	if maxAmount > 0 && amount > maxAmount {
		return 0, common.NewMessage("Top-up amount cannot exceed {{max}}", map[string]any{"max": maxAmount})
	}
	return 0, common.NewMessage("Invalid top-up amount")
}

// paymentError answers payment endpoints in their {"message": "error",
// "data": text} shape. When err is or wraps a *common.Message, the response
// also carries message_key and message_params for the web console.
func paymentError(c *gin.Context, err error) {
	err = common.PublicError(err)
	body := gin.H{"message": "error", "data": err.Error()}
	var message *common.Message
	if errors.As(err, &message) {
		maps.Copy(body, message.Fields())
	}
	c.JSON(http.StatusOK, body)
}

func rejectInvalidCreditedQuota(c *gin.Context, userId int, quota decimal.Decimal) bool {
	creditedQuota, err := validateCreditedQuota(quota)
	if err == nil {
		err = model.ValidateTopUpQuotaCapacity(userId, creditedQuota)
	}
	if err != nil {
		paymentError(c, err)
		return true
	}
	return false
}

func rejectInvalidTopUpQuota(c *gin.Context, userId int, amount int64) bool {
	creditedQuota, err := validateTopUpQuota(amount)
	if err == nil {
		err = model.ValidateTopUpQuotaCapacity(userId, creditedQuota)
	}
	if err != nil {
		paymentError(c, err)
		return true
	}
	return false
}

// 旧页面即使提交相同的数值，也不能把人民币输入误认为美元面额。
func validTopUpCurrency(currency string) bool {
	if operation_setting.CNYTopUpRate() > 0 {
		return currency == "USD" && operation_setting.CNYTopUpReady()
	}
	return currency == ""
}

// 两条充值通道使用同一套分组价、折扣、展示单位和额度上限。
func prepareOnlineTopUp(c *gin.Context, provider string) (*model.TopUp, int64) {
	if !requirePaymentCompliance(c) {
		return nil, 0
	}
	var req EpayRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return nil, 0
	}
	// 即使新旧两份报价的实付数字相等，跨切换的页面也必须重新确认到账币种。
	rate := operation_setting.CNYTopUpRate()
	if req.CNYPerUSD != rate || !validTopUpCurrency(req.AmountCurrency) {
		paymentError(c, common.NewMessage("Top-up settings changed. Refresh the page and confirm again."))
		return nil, 0
	}
	minimum := getMinTopup()
	if provider == model.PaymentProviderBEPusdt {
		minimum = displayMinTopup(max(5, operation_setting.MinTopUp))
	}
	if req.Amount < minimum {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": minimum}))
		return nil, 0
	}
	id := c.GetInt("id")
	if rejectInvalidTopUpQuota(c, id, req.Amount) {
		return nil, 0
	}

	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return nil, 0
	}
	payMoney := getPayMoney(req.Amount, group)
	if payMoney < 0.01 || ((rate > 0 || provider == model.PaymentProviderBEPusdt) && payMoney < 5) {
		paymentError(c, common.NewMessage("Payment amount is too low"))
		return nil, 0
	}

	money := strconv.FormatFloat(payMoney, 'f', 2, 64)
	if (req.QuotedMoney == nil && (rate > 0 || provider == model.PaymentProviderBEPusdt)) ||
		(req.QuotedMoney != nil && *req.QuotedMoney != money) {
		paymentError(c, common.NewMessage("Payment request failed"))
		return nil, 0
	}

	amount := req.Amount
	if rate == 0 && operation_setting.GetQuotaDisplayType() == operation_setting.QuotaDisplayTypeTokens {
		dAmount := decimal.NewFromInt(amount)
		dQuotaPerUnit := decimal.NewFromFloat(common.QuotaPerUnit)
		amount = dAmount.Div(dQuotaPerUnit).IntPart()
	}
	tradeNo := common.GetUUID()
	if rate > 0 {
		tradeNo = model.USDOrderPrefix + tradeNo[len(model.USDOrderPrefix):]
	}
	topUp := &model.TopUp{
		UserId:          id,
		Amount:          amount,
		Money:           payMoney,
		TradeNo:         tradeNo,
		PaymentMethod:   req.PaymentMethod,
		PaymentProvider: provider,
		CreateTime:      time.Now().Unix(),
		Status:          common.TopUpStatusPending,
	}
	return topUp, req.Amount
}

func RequestEpay(c *gin.Context) {
	topUp, requestedAmount := prepareOnlineTopUp(c, model.PaymentProviderEpay)
	if topUp == nil {
		return
	}
	if !operation_setting.ContainsPayMethod(topUp.PaymentMethod) {
		paymentError(c, common.NewMessage("Payment method does not exist"))
		return
	}

	returnUrl, err := url.Parse(paymentReturnPath("/wallet?show_history=true"))
	if err != nil || !returnUrl.IsAbs() || returnUrl.Host == "" {
		paymentError(c, common.NewMessage("Callback URL configuration error"))
		return
	}
	notifyUrl, err := url.Parse(strings.TrimRight(service.GetCallbackAddress(), "/") + "/api/user/epay/notify")
	if err != nil || !notifyUrl.IsAbs() || notifyUrl.Host == "" {
		paymentError(c, common.NewMessage("Callback URL configuration error"))
		return
	}
	client := GetEpayClient()
	if client == nil {
		paymentError(c, common.NewMessage("Payment information has not been configured by administrator"))
		return
	}
	uri, params, err := client.Purchase(&epay.PurchaseArgs{
		Type:           topUp.PaymentMethod,
		ServiceTradeNo: topUp.TradeNo,
		Name:           fmt.Sprintf("TUC%d", requestedAmount),
		Money:          strconv.FormatFloat(topUp.Money, 'f', 2, 64),
		Device:         epay.PC,
		NotifyUrl:      notifyUrl,
		ReturnUrl:      returnUrl,
	})
	if err != nil {
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}
	err = topUp.Insert()
	if err != nil {
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": params, "url": uri})
}

// tradeNo lock
var orderLocks sync.Map
var createLock sync.Mutex

// refCountedMutex 带引用计数的互斥锁，确保最后一个使用者才从 map 中删除
type refCountedMutex struct {
	mu       sync.Mutex
	refCount int
}

// LockOrder 尝试对给定订单号加锁
func LockOrder(tradeNo string) {
	createLock.Lock()
	var rcm *refCountedMutex
	if v, ok := orderLocks.Load(tradeNo); ok {
		rcm = v.(*refCountedMutex)
	} else {
		rcm = &refCountedMutex{}
		orderLocks.Store(tradeNo, rcm)
	}
	rcm.refCount++
	createLock.Unlock()
	rcm.mu.Lock()
}

// UnlockOrder 释放给定订单号的锁
func UnlockOrder(tradeNo string) {
	v, ok := orderLocks.Load(tradeNo)
	if !ok {
		return
	}
	rcm := v.(*refCountedMutex)
	rcm.mu.Unlock()

	createLock.Lock()
	rcm.refCount--
	if rcm.refCount == 0 {
		orderLocks.Delete(tradeNo)
	}
	createLock.Unlock()
}

func EpayNotify(c *gin.Context) {
	info := verifyEpayCallback(c)
	if info == nil {
		c.String(http.StatusOK, "fail")
		return
	}
	if info.TradeStatus == epay.StatusTradeSuccess {
		// 进程内锁只减少竞争，跨实例幂等由结算事务保证。
		LockOrder(info.ServiceTradeNo)
		defer UnlockOrder(info.ServiceTradeNo)
		_, err := model.RechargeEpay(info.ServiceTradeNo, info.Type, info.Money, c.ClientIP())
		if err != nil {
			logger.LogWarn(c.Request.Context(), common.LogText("Epay top-up settlement failed"))
			c.String(http.StatusOK, "fail")
			return
		}
	}
	c.String(http.StatusOK, "success")
}

func RequestAmount(c *gin.Context) {
	var req AmountRequest
	err := c.ShouldBindJSON(&req)
	if err != nil {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}

	if !validTopUpCurrency(req.AmountCurrency) {
		paymentError(c, common.NewMessage("Top-up settings changed. Refresh the page and confirm again."))
		return
	}
	if req.Amount < getMinTopup() {
		paymentError(c, common.NewMessage("Top-up amount cannot be less than {{min}}", map[string]any{"min": getMinTopup()}))
		return
	}
	id := c.GetInt("id")
	if rejectInvalidTopUpQuota(c, id, req.Amount) {
		return
	}
	group, err := model.GetUserGroup(id, true)
	if err != nil {
		paymentError(c, common.NewMessage("Failed to get the user group"))
		return
	}
	payMoney := getPayMoney(req.Amount, group)
	if payMoney < 0.01 || (operation_setting.CNYTopUpRate() > 0 && payMoney < 5) {
		paymentError(c, common.NewMessage("Payment amount is too low"))
		return
	}
	response := gin.H{"message": "success", "data": strconv.FormatFloat(payMoney, 'f', 2, 64)}
	if req.AmountCurrency == "USD" {
		response["amount_currency"] = "USD"
		response["payment_currency"] = "CNY"
	}
	c.JSON(http.StatusOK, response)
}

type topupRecord struct {
	*model.TopUp
	AmountCurrency string `json:"amount_currency,omitempty"`
}

func topupHistory(orders []*model.TopUp) []topupRecord {
	records := make([]topupRecord, len(orders))
	for i, order := range orders {
		records[i].TopUp = order
		if order.IsUSDOrder() {
			records[i].AmountCurrency = "USD"
		}
	}
	return records
}

func GetUserTopUps(c *gin.Context) {
	userId := c.GetInt("id")
	pageInfo := common.GetPageQuery(c)
	keyword := c.Query("keyword")

	var (
		topups []*model.TopUp
		total  int64
		err    error
	)
	if keyword != "" {
		topups, total, err = model.SearchUserTopUps(userId, keyword, pageInfo)
	} else {
		topups, total, err = model.GetUserTopUps(userId, pageInfo)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}

	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(topupHistory(topups))
	common.ApiSuccess(c, pageInfo)
}

// GetAllTopUps 管理员获取全平台充值记录
func GetAllTopUps(c *gin.Context) {
	pageInfo := common.GetPageQuery(c)
	keyword := c.Query("keyword")

	var (
		topups []*model.TopUp
		total  int64
		err    error
	)
	if keyword != "" {
		topups, total, err = model.SearchAllTopUps(keyword, pageInfo)
	} else {
		topups, total, err = model.GetAllTopUps(pageInfo)
	}
	if err != nil {
		common.ApiError(c, err)
		return
	}

	pageInfo.SetTotal(int(total))
	pageInfo.SetItems(topupHistory(topups))
	common.ApiSuccess(c, pageInfo)
}

type AdminCompleteTopupRequest struct {
	TradeNo string `json:"trade_no"`
}

// AdminCompleteTopUp 管理员补单接口
func AdminCompleteTopUp(c *gin.Context) {
	var req AdminCompleteTopupRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.TradeNo == "" {
		common.ApiErrorT(c, "Invalid parameters")
		return
	}

	// 订单级互斥，防止并发补单
	LockOrder(req.TradeNo)
	defer UnlockOrder(req.TradeNo)

	if err := model.ManualCompleteTopUp(req.TradeNo, c.ClientIP()); err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, nil)
}
