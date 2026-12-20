package controller

import (
	"bytes"
	"crypto/md5"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type bepusdtGateway func(*http.Request) (*http.Response, error)

func (f bepusdtGateway) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestBEPusdtWalletAvailability(t *testing.T) {
	setupEpayCallbackTest(t)
	t.Setenv("BEPUSDT_BASE_URL", "https://pay.fy-meow.com/")
	t.Setenv("BEPUSDT_TRADE_TYPES", "usdt.trc20, usdt.erc20,usdt.bep20,usdt.solana,usdt.trc20,usdt.ton")
	t.Setenv("BEPUSDT_API_TOKEN", "")
	engine := gin.New()
	engine.GET("/info", GetTopUpInfo)
	info := func() map[string]any {
		w := httptest.NewRecorder()
		engine.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/info", nil))
		var result struct{ Data map[string]any }
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
		assert.NotContains(t, w.Body.String(), "fixture-token")
		assert.NotContains(t, fmt.Sprint(result.Data["pay_methods"]), "usdt")
		return result.Data
	}
	assert.NotContains(t, info(), "bepusdt_trade_types")
	t.Setenv("BEPUSDT_API_TOKEN", "fixture-token")
	assert.Equal(t, []any{"usdt.trc20", "usdt.erc20", "usdt.bep20", "usdt.solana"}, info()["bepusdt_trade_types"])
	t.Setenv("BEPUSDT_BASE_URL", "https://pay.fy-meow.com.invalid")
	assert.NotContains(t, info(), "bepusdt_trade_types")
	t.Setenv("BEPUSDT_BASE_URL", "https://pay.fy-meow.com")
	operation_setting.GetPaymentSetting().ComplianceConfirmed = false
	assert.NotContains(t, info(), "bepusdt_trade_types")
}

func TestBEPusdtCheckoutAndSettlement(t *testing.T) {
	setupEpayOrders(t)
	t.Setenv("BEPUSDT_BASE_URL", "https://pay.fy-meow.com")
	t.Setenv("BEPUSDT_TRADE_TYPES", "usdt.solana")
	t.Setenv("BEPUSDT_API_TOKEN", "fixture-token")
	user := model.User{Username: "usdt", Group: "default", Quota: 7}
	require.NoError(t, model.DB.Create(&user).Error)
	if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
		var version string
		require.NoError(t, model.DB.Raw("SELECT sqlite_version()").Scan(&version).Error)
		t.Logf("database: sqlite %s", version)
	}
	engine := gin.New()
	engine.POST("/pay", func(c *gin.Context) { c.Set("id", user.Id) }, RequestBEPusdt)
	engine.POST("/notify", BEPusdtNotify)
	engine.POST("/complete", AdminCompleteTopUp)
	post := func(path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		engine.ServeHTTP(w, req)
		return w
	}

	const tradeID = "Qwerty123456789AbC"
	const checkout = "https://pay.fy-meow.com/pay/checkout/" + tradeID
	const txID = "testTx123"
	const payBody = `{"payment_method":"usdt.solana","amount":5,"quoted_money":"6.00"}`
	order := map[string]any{
		"trade_id": tradeID, "trade_type": "usdt.solana", "status": 1, "fiat": "CNY",
		"amount": "6", "actual_amount": "0.8100", "token": "fixtureAddress", "payment_url": checkout,
	}
	var orderID string
	var redirect, unavailable bool
	var calls int
	oldTransport := bepusdtClient.Transport
	t.Cleanup(func() { bepusdtClient.Transport = oldTransport })
	bepusdtClient.Transport = bepusdtGateway(func(r *http.Request) (*http.Response, error) {
		calls++
		assert.Equal(t, http.MethodPost, r.Method)
		assert.Equal(t, "https", r.URL.Scheme)
		assert.Equal(t, "pay.fy-meow.com", r.URL.Host)
		assert.Empty(t, r.URL.RawQuery)
		assert.Equal(t, "application/json", r.Header.Get("Content-Type"))
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		assert.NotContains(t, string(raw), "fixture-token")
		if redirect {
			return &http.Response{StatusCode: 307, Header: http.Header{"Location": {"https://invalid.example/"}}, Body: http.NoBody}, nil
		}
		if unavailable {
			return nil, io.ErrUnexpectedEOF
		}
		switch r.URL.Path {
		case "/api/v1/order/create-transaction":
			var fields map[string]any
			if err := common.Unmarshal(raw, &fields); err != nil {
				return nil, err
			}
			orderID, _ = fields["order_id"].(string)
			assert.Regexp(t, "^[a-f0-9]{32}$", orderID)
			// 独立按 v1.24.4 的实际字段顺序构造签名，不能把数值 6 签成 6.00。
			signed := "amount=6&fiat=CNY&notify_url=https://dashboard.example.com/api/user/bepusdt/notify&order_id=" + orderID + "&redirect_url=https://dashboard.example.com/wallet?show_history=true&trade_type=usdt.solana"
			assert.Equal(t, map[string]any{
				"amount": float64(6), "fiat": "CNY", "order_id": orderID, "trade_type": "usdt.solana",
				"notify_url":   "https://dashboard.example.com/api/user/bepusdt/notify",
				"redirect_url": "https://dashboard.example.com/wallet?show_history=true",
				"signature":    fmt.Sprintf("%x", md5.Sum([]byte(signed+"fixture-token"))),
			}, fields)
			order["order_id"] = orderID
		case "/api/v1/pay/info":
			assert.JSONEq(t, `{"trade_id":"Qwerty123456789AbC"}`, string(raw))
		default:
			return nil, fmt.Errorf("unexpected gateway path %s", r.URL.Path)
		}
		reply, err := common.Marshal(gin.H{"status_code": 200, "message": "success", "data": order})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(reply))}, err
	})

	operation_setting.MinTopUp = 1
	for _, body := range []string{
		`{"payment_method":"usdt.solana","amount":5}`,
		`{"payment_method":"usdt.solana","amount":4,"quoted_money":"4.80"}`,
		`{"payment_method":"usdt.solana","amount":5,"quoted_money":"5.99"}`,
		`{"payment_method":"usdt.trc20","amount":5,"quoted_money":"6.00"}`,
		`{"payment_method":"alipay","amount":5,"quoted_money":"6.00"}`,
		`{"payment_method":"usdt.solana","amount":9223372036854775807,"quoted_money":"6.00"}`,
	} {
		assert.Contains(t, post("/pay", body).Body.String(), `"message":"error"`)
	}
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{5: 0.8}
	assert.Contains(t, post("/pay", `{"payment_method":"usdt.solana","amount":5,"quoted_money":"4.80"}`).Body.String(), `"message":"error"`)
	operation_setting.GetPaymentSetting().AmountDiscount = nil
	require.Zero(t, calls)

	redirect = true
	assert.Contains(t, post("/pay", payBody).Body.String(), `"message":"error"`)
	assert.Equal(t, 1, calls)
	redirect = false
	order["payment_url"] = checkout + "?next=other"
	assert.Contains(t, post("/pay", payBody).Body.String(), `"message":"error"`)
	order["payment_url"] = checkout
	order["trade_type"] = "usdt.erc20"
	assert.Contains(t, post("/pay", payBody).Body.String(), `"message":"error"`)
	order["trade_type"] = "usdt.solana"
	assert.JSONEq(t, `{"message":"success","data":{"pay_link":"`+checkout+`"}}`, post("/pay", payBody).Body.String())
	var orders []model.TopUp
	require.NoError(t, model.DB.Find(&orders).Error)
	require.Len(t, orders, 1)
	pending := orders[0]
	assert.Equal(t, model.PaymentProviderBEPusdt, pending.PaymentProvider)
	assert.Equal(t, "usdt.solana", pending.PaymentMethod)
	assert.Equal(t, 6.0, pending.Money)
	assert.Equal(t, common.TopUpStatusPending, pending.Status)
	manual := post("/complete", fmt.Sprintf(`{"trade_no":%q}`, pending.TradeNo))
	require.Contains(t, manual.Body.String(), `"success":false`)
	require.Equal(t, common.TopUpStatusPending, model.GetTopUpByTradeNo(pending.TradeNo).Status)
	_, err := model.RechargeEpay(pending.TradeNo, "alipay", "6", "")
	assert.ErrorIs(t, err, model.ErrPaymentMethodMismatch)
	_, err = model.RechargeBEPusdt(pending.TradeNo, "usdt.trc20", "6", "")
	assert.ErrorIs(t, err, model.ErrPaymentMethodMismatch)

	delete(order, "payment_url")
	delete(order, "amount")
	order["money"], order["status"], order["trade_url"] = "6", 2, "https://solscan.io/tx/"+txID
	notify := map[string]any{"amount": 6.0, "actual_amount": "0.8100", "order_id": orderID, "trade_id": tradeID, "token": "fixtureAddress", "status": 2, "block_transaction_id": txID}
	callback := func(fields map[string]any) string {
		// actual_amount 是字符串，保留末尾两个零。
		signed := fmt.Sprintf("actual_amount=%v&amount=%v", fields["actual_amount"], fields["amount"])
		if fields["block_transaction_id"] != "" {
			signed += "&block_transaction_id=" + fmt.Sprint(fields["block_transaction_id"])
		}
		signed += fmt.Sprintf("&order_id=%v&status=%v&token=%v&trade_id=%vfixture-token",
			fields["order_id"], fields["status"], fields["token"], fields["trade_id"])
		fields["signature"] = fmt.Sprintf("%x", md5.Sum([]byte(signed)))
		raw, err := common.Marshal(fields)
		require.NoError(t, err)
		return string(raw)
	}
	valid := callback(notify)
	before := calls
	assert.NotEqual(t, 200, post("/notify", strings.Replace(valid, "0.8100", "0.81", 1)).Code)
	for key, value := range map[string]any{"amount": 5.99, "actual_amount": "0.81", "token": "anotherAddress", "trade_id": "Zwerty123456789AbC", "order_id": common.GetUUID(), "status": 3, "block_transaction_id": ""} {
		wrong := maps.Clone(notify)
		wrong[key] = value
		assert.NotEqual(t, 200, post("/notify", callback(wrong)).Code, key)
	}
	assert.Equal(t, before, calls)
	for key, value := range map[string]any{"status": 1, "trade_id": "different", "order_id": "unrelated", "trade_type": "usdt.trc20", "fiat": "USD", "money": "6.001", "actual_amount": "0.99", "token": "other", "trade_url": "https://solscan.io/tx/other"} {
		old := order[key]
		order[key] = value
		assert.NotEqual(t, 200, post("/notify", valid).Code, key)
		order[key] = old
	}
	unavailable = true
	assert.NotEqual(t, 200, post("/notify", valid).Code)
	unavailable = false
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, 7, user.Quota)
	require.NoError(t, model.DB.Model(&user).Update("quota", common.MaxWalletQuota).Error)
	assert.NotEqual(t, 200, post("/notify", valid).Code)
	assert.Equal(t, common.TopUpStatusPending, model.GetTopUpByTradeNo(pending.TradeNo).Status)
	require.NoError(t, model.DB.Model(&user).Update("quota", 7).Error)
	results := make(chan *httptest.ResponseRecorder, 2)
	for range 2 {
		go func() { results <- post("/notify", valid) }()
	}
	for range 2 {
		w := <-results
		assert.Equal(t, 200, w.Code)
		assert.Equal(t, "ok", w.Body.String())
	}
	unavailable = true // 已经复核入账的订单无需再次依赖网关可用性。
	assert.Equal(t, "ok", post("/notify", valid).Body.String())
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, 7+5*500000, user.Quota)
	assert.Equal(t, common.TopUpStatusSuccess, model.GetTopUpByTradeNo(pending.TradeNo).Status)
	var logs []model.Log
	require.NoError(t, model.LOG_DB.Where("user_id = ? AND type = ?", user.Id, model.LogTypeTopup).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Contains(t, logs[0].Other, "bepusdt")

	alipay := model.TopUp{UserId: user.Id, Amount: 5, Money: 6, PaymentProvider: model.PaymentProviderEpay, PaymentMethod: "alipay", TradeNo: common.GetUUID(), Status: common.TopUpStatusPending}
	require.NoError(t, alipay.Insert())
	manual = post("/complete", fmt.Sprintf(`{"trade_no":%q}`, alipay.TradeNo))
	require.Contains(t, manual.Body.String(), `"success":true`)
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, 7+10*500000, user.Quota)
}
