package controller

import (
	"bytes"
	"context"
	"crypto/md5"
	"crypto/subtle"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

const bepusdtOrigin = "https://pay.fy-meow.com"

var (
	bepusdtClient = &http.Client{
		Timeout:       4 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	bepusdtOrderID  = regexp.MustCompile("^([0-9a-f]{3}|" + model.USDOrderPrefix + ")[0-9a-f]{29}$")
	bepusdtTradeID  = regexp.MustCompile("^[a-zA-Z0-9]{18}$")
	bepusdtChainID  = regexp.MustCompile("^[a-zA-Z0-9]{1,128}$")
	bepusdtQuantity = regexp.MustCompile("^[0-9]{1,16}([.][0-9]{1,18})?$")
)

// 运维仅在确认链监听正常后将其加入白名单。密钥与易支付配置完全独立。
func bepusdtConfig() (string, []string) {
	key := strings.TrimSpace(os.Getenv("BEPUSDT_API_TOKEN"))
	if !isPaymentComplianceConfirmed() || key == "" ||
		strings.TrimSuffix(strings.TrimSpace(os.Getenv("BEPUSDT_BASE_URL")), "/") != bepusdtOrigin {
		return "", nil
	}
	var networks []string
	for entry := range strings.SplitSeq(os.Getenv("BEPUSDT_TRADE_TYPES"), ",") {
		network := strings.TrimSpace(entry)
		switch network {
		case "usdt.trc20", "usdt.erc20", "usdt.bep20", "usdt.solana":
			if !slices.Contains(networks, network) {
				networks = append(networks, network)
			}
		}
	}
	return key, networks
}

// v1.24.4 的 EpusdtSign 按 JSON 解码后的类型拼接。amount 是数字，actual_amount 必须保留原字符串。
func bepusdtSignature(fields map[string]any, key string) string {
	var parts []string
	for _, name := range slices.Sorted(maps.Keys(fields)) {
		value := fields[name]
		if name != "signature" && value != nil && value != "" {
			parts = append(parts, name+"="+fmt.Sprint(value))
		}
	}
	return fmt.Sprintf("%x", md5.Sum([]byte(strings.Join(parts, "&")+key)))
}

type bepusdtOrder struct {
	OrderID      string `json:"order_id"`
	TradeID      string `json:"trade_id"`
	TradeType    string `json:"trade_type"`
	Status       int    `json:"status"`
	Fiat         string `json:"fiat"`
	Amount       string `json:"amount"` // 下单返回的法币金额
	Money        string `json:"money"`  // 查单返回的法币金额
	ActualAmount string `json:"actual_amount"`
	Address      string `json:"token"`
	PaymentURL   string `json:"payment_url"`
	TradeURL     string `json:"trade_url"`
}

func bepusdtPost(ctx context.Context, path string, fields map[string]any) *bepusdtOrder {
	body, err := common.Marshal(fields)
	if err != nil {
		return nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, bepusdtOrigin+path, bytes.NewReader(body))
	if err != nil {
		return nil
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := bepusdtClient.Do(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil
	}
	const limit = 64 << 10
	raw, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	var reply struct {
		Code int          `json:"status_code"`
		Data bepusdtOrder `json:"data"`
	}
	if err != nil || len(raw) > limit || common.Unmarshal(raw, &reply) != nil || reply.Code != 200 || reply.Data.Fiat != "CNY" {
		return nil
	}
	return &reply.Data
}

// 固定金额订单不能重选网络。用现有唯一订单号同时绑定两端 ID 以及首次报价的收币地址和数量。
func bepusdtTradeNo(orderID, tradeID, address, quantity string) string {
	binding := common.Sha256Raw([]byte(address + ":" + quantity))
	return fmt.Sprintf("%s.%s.%x", orderID, tradeID, binding[:16])
}

func RequestBEPusdt(c *gin.Context) {
	topUp, _ := prepareOnlineTopUp(c, model.PaymentProviderBEPusdt)
	if topUp == nil {
		return
	}
	key, networks := bepusdtConfig()
	if !slices.Contains(networks, topUp.PaymentMethod) {
		paymentError(c, common.NewMessage("Payment method does not exist"))
		return
	}
	notify := strings.TrimRight(service.GetCallbackAddress(), "/") + "/api/user/bepusdt/notify"
	redirect := paymentReturnPath("/wallet?show_history=true")
	for _, target := range []string{notify, redirect} {
		u, err := url.Parse(target)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || strings.Contains(target, "&") {
			paymentError(c, common.NewMessage("Callback URL configuration error"))
			return
		}
	}
	fields := map[string]any{
		"order_id": topUp.TradeNo, "trade_type": topUp.PaymentMethod, "amount": topUp.Money,
		"fiat": "CNY", "notify_url": notify, "redirect_url": redirect,
	}
	fields["signature"] = bepusdtSignature(fields, key)
	order := bepusdtPost(c.Request.Context(), "/api/v1/order/create-transaction", fields)
	if order == nil || order.Status != 1 || order.OrderID != topUp.TradeNo || order.TradeType != topUp.PaymentMethod ||
		!bepusdtTradeID.MatchString(order.TradeID) || order.PaymentURL != bepusdtOrigin+"/pay/checkout/"+order.TradeID ||
		!topUp.MatchesPaidMoney(order.Amount) || !bepusdtChainID.MatchString(order.Address) ||
		!bepusdtQuantity.MatchString(order.ActualAmount) || !strings.ContainsAny(order.ActualAmount, "123456789") {
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}
	topUp.TradeNo = bepusdtTradeNo(order.OrderID, order.TradeID, order.Address, order.ActualAmount)
	if err := topUp.Insert(); err != nil {
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "success", "data": gin.H{"pay_link": order.PaymentURL}})
}

func BEPusdtNotify(c *gin.Context) {
	key, networks := bepusdtConfig()
	if key == "" || len(networks) == 0 {
		c.String(http.StatusServiceUnavailable, "fail")
		return
	}
	var fields map[string]any
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 8192))
	if err != nil || common.Unmarshal(raw, &fields) != nil || len(fields) != 8 {
		c.String(http.StatusBadRequest, "fail")
		return
	}
	signature, _ := fields["signature"].(string)
	orderID, _ := fields["order_id"].(string)
	tradeID, _ := fields["trade_id"].(string)
	amount, _ := fields["amount"].(float64)
	quantity, _ := fields["actual_amount"].(string)
	address, _ := fields["token"].(string)
	txID, _ := fields["block_transaction_id"].(string)
	if fields["status"] != float64(2) || !bepusdtOrderID.MatchString(orderID) || !bepusdtTradeID.MatchString(tradeID) ||
		amount < 5 || !bepusdtQuantity.MatchString(quantity) || !bepusdtChainID.MatchString(address) || !bepusdtChainID.MatchString(txID) ||
		subtle.ConstantTimeCompare([]byte(signature), []byte(bepusdtSignature(fields, key))) != 1 {
		c.String(http.StatusBadRequest, "fail")
		return
	}

	tradeNo := bepusdtTradeNo(orderID, tradeID, address, quantity)
	LockOrder(tradeNo)
	defer UnlockOrder(tradeNo)
	topUp := model.GetTopUpByTradeNo(tradeNo)
	if topUp == nil || topUp.TradeNo != tradeNo || topUp.PaymentProvider != model.PaymentProviderBEPusdt ||
		!slices.Contains(networks, topUp.PaymentMethod) || !topUp.MatchesPaidMoney(strconv.FormatFloat(amount, 'f', -1, 64)) {
		c.String(http.StatusConflict, "fail")
		return
	}
	if topUp.Status == common.TopUpStatusSuccess {
		c.String(http.StatusOK, "ok")
		return
	}
	if topUp.Status != common.TopUpStatusPending {
		c.String(http.StatusConflict, "fail")
		return
	}

	// 通知本身不含网络和法币类型。只从固定网关复核，trade_url 仅用于匹配链上交易号。
	info := bepusdtPost(c.Request.Context(), "/api/v1/pay/info", map[string]any{"trade_id": tradeID})
	if info == nil || info.Status != 2 || info.TradeID != tradeID || info.OrderID != orderID ||
		info.TradeType != topUp.PaymentMethod || info.Address != address || info.ActualAmount != quantity ||
		!strings.HasSuffix(info.TradeURL, "/"+txID) || !topUp.MatchesPaidMoney(info.Money) {
		c.String(http.StatusBadGateway, "fail")
		return
	}
	if _, err := model.RechargeBEPusdt(tradeNo, info.TradeType, info.Money, c.ClientIP()); err != nil {
		c.String(http.StatusInternalServerError, "fail")
		return
	}
	c.String(http.StatusOK, "ok")
}
