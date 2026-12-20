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

	"github.com/Calcium-Ion/go-epay/epay"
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

// 同一用户跨面额切换，旧订单按人民币面额、新订单按美元面额各结算一次。
func TestCNYTopUpSwitch(t *testing.T) {
	setupEpayOrders(t)
	t.Setenv("BEPUSDT_BASE_URL", "https://pay.fy-meow.com")
	t.Setenv("BEPUSDT_API_TOKEN", "fixture-token")
	t.Setenv("BEPUSDT_TRADE_TYPES", "usdt.trc20")
	previousRate := operation_setting.USDExchangeRate
	t.Cleanup(func() { operation_setting.USDExchangeRate = previousRate })
	operation_setting.MinTopUp = 1
	operation_setting.Price, operation_setting.USDExchangeRate = 1, 1
	user := model.User{Username: "switch", Group: "default", Quota: 7}
	require.NoError(t, model.DB.Create(&user).Error)
	engine := gin.New()
	engine.Use(func(c *gin.Context) { c.Set("id", user.Id) })
	engine.POST("/info", GetTopUpInfo)
	engine.POST("/history", GetUserTopUps)
	engine.POST("/all", GetAllTopUps)
	engine.POST("/complete", AdminCompleteTopUp)
	engine.POST("/amount", RequestAmount)
	engine.POST("/alipay", RequestEpay)
	engine.POST("/usdt.trc20", RequestBEPusdt)
	engine.POST("/epay/notify", EpayNotify)
	engine.POST("/bepusdt/notify", BEPusdtNotify)
	post := func(path, body string) string {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		if path == "/epay/notify" {
			req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		} else {
			req.Header.Set("Content-Type", "application/json")
		}
		engine.ServeHTTP(w, req)
		return w.Body.String()
	}
	var payments []string
	gateway := map[string]map[string]any{}
	transport := bepusdtClient.Transport
	t.Cleanup(func() { bepusdtClient.Transport = transport })
	bepusdtClient.Transport = bepusdtGateway(func(r *http.Request) (*http.Response, error) {
		var fields map[string]any
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		require.NoError(t, common.Unmarshal(body, &fields))
		var reply map[string]any
		switch r.URL.Path {
		case "/api/v1/order/create-transaction":
			money := 5.0
			if len(gateway) > 0 {
				money = 6.71
				assert.Regexp(t, "^USD[0-9a-f]{29}$", fields["order_id"])
			}
			assert.Equal(t, money, fields["amount"])
			tradeID := fmt.Sprintf("Usdt%014d", len(gateway)+1)
			reply = map[string]any{"order_id": fields["order_id"], "trade_id": tradeID, "status": 1, "fiat": "CNY", "trade_type": "usdt.trc20", "amount": fmt.Sprint(money), "token": "TestWallet", "actual_amount": "0.75", "payment_url": bepusdtOrigin + "/pay/checkout/" + tradeID}
			gateway[tradeID] = reply
			notify := map[string]any{"order_id": fields["order_id"], "trade_id": tradeID, "status": 2, "amount": money, "actual_amount": "0.75", "token": "TestWallet", "block_transaction_id": "Tx" + tradeID}
			notify["signature"] = bepusdtSignature(notify, "fixture-token")
			raw, err := common.Marshal(notify)
			require.NoError(t, err)
			payments = append(payments, string(raw))
		case "/api/v1/pay/info":
			id := fields["trade_id"].(string)
			reply = maps.Clone(gateway[id])
			reply["money"], reply["status"], reply["trade_url"] = reply["amount"], 2, "https://tronscan.org/#/transaction/Tx"+id
			delete(reply, "amount")
		default:
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		data, err := common.Marshal(gin.H{"data": reply, "status_code": 200})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, err
	})
	create := func(method string, amount int, price, rateField string) string {
		response := post("/"+method, fmt.Sprintf(`{"amount":%d,"payment_method":%q,"quoted_money":%q%s}`, amount, method, price, rateField))
		var order struct {
			Message string
			Data    map[string]string
		}
		require.NoError(t, common.Unmarshal([]byte(response), &order))
		require.Equal(t, "success", order.Message)
		if method == "alipay" {
			assert.Equal(t, price, order.Data["money"])
			signed := fmt.Sprintf("money=%s&out_trade_no=%s&pid=epay_id&trade_status=TRADE_SUCCESS&type=alipay", price, order.Data["out_trade_no"])
			payments = append(payments, signed+"&sign_type=MD5&sign="+epay.MD5String(signed, "test-key"))
		}
		return order.Data["out_trade_no"]
	}
	assert.NotContains(t, post("/info", ""), "cny_per_usd")
	for _, amount := range []int{5, 10, 50} {
		create("alipay", amount, fmt.Sprintf("%d.00", amount), "")
	}
	create("usdt.trc20", 5, "5.00", "")
	require.Len(t, payments, 4)
	common.QuotaPerUnit = 3354350
	for _, pair := range [][2]float64{{6.7087, 1}, {1, 6.7087}} {
		operation_setting.Price, operation_setting.USDExchangeRate = pair[0], pair[1]
		assert.Equal(t, 6.7087, operation_setting.LegacyQuotaFactor())
		assert.Contains(t, post("/amount", `{"amount":5}`), `"message":"error"`)
		assert.Contains(t, post("/alipay", `{"payment_method":"alipay","amount":5,"quoted_money":"5.00","cny_per_usd":6.7087}`), `"message":"error"`)
	}
	// 即使汇率配置不完整，也要按旧面额结算在途订单。
	require.Equal(t, "success", post("/epay/notify", payments[0]))
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	require.Equal(t, 7+2500000, user.Quota)
	operation_setting.Price, operation_setting.USDExchangeRate = 6.7087, 6.7087
	// 保留旧配置的人民币起点与折扣，验证美元接口不会复用旧档位或改写后台。
	operation_setting.MinTopUp = 5
	operation_setting.PayMethods[0]["min_topup"] = "5"
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{10: 0.5}
	info := post("/info", "")
	for _, field := range []string{`"cny_per_usd":6.7087`, `"amount_currency":"USD"`, `"amount_options":[1,5,10,20,50,100]`, `"bepusdt_min_topup":1`, `"min_topup":1`, `"min_topup":"1"`, `"discount":{}`} {
		assert.Contains(t, info, field)
	}
	assert.Equal(t, "5", operation_setting.PayMethods[0]["min_topup"])
	assert.Contains(t, post("/amount", `{"amount":5}`), `"message":"error"`)
	quote := func(amount string) string {
		return post("/amount", fmt.Sprintf(`{"amount":%s,"amount_currency":"USD"}`, amount))
	}
	for face, price := range map[string]string{"1": "6.71", "5": "33.54", "10": "67.09", "20": "134.17", "50": "335.44", "100": "670.87", "7": "46.96"} {
		assert.JSONEq(t, fmt.Sprintf(`{"message":"success","data":%q,"amount_currency":"USD","payment_currency":"CNY"}`, price), quote(face), face)
	}
	for _, bad := range []string{"-1", "0", "1.5", "9223372036854775807"} {
		assert.Contains(t, quote(bad), `"message":"error"`)
	}
	const rateField = `,"cny_per_usd":6.7087,"amount_currency":"USD"`
	for _, method := range []string{"alipay", "usdt.trc20"} {
		for _, bad := range []string{"", `,"cny_per_usd":6.7087`, `,"cny_per_usd":6.7087,"amount_currency":"CNY"`, `,"cny_per_usd":1,"amount_currency":"USD"`} {
			response := post("/"+method, fmt.Sprintf(`{"payment_method":%q,"amount":1,"quoted_money":"6.71"%s}`, method, bad))
			assert.Contains(t, response, `"message":"error"`)
		}
		for _, bad := range []string{"", `,"quoted_money":"6.70"`} {
			assert.Contains(t, post("/"+method, fmt.Sprintf(`{"payment_method":%q,"amount":1%s%s}`, method, rateField, bad)), `"message":"error"`)
		}
		create(method, 1, "6.71", rateField)
	}
	for _, path := range []string{"/history", "/all"} {
		var history struct {
			Data struct {
				Items []struct {
					Amount         int64
					AmountCurrency string `json:"amount_currency"`
				}
			}
		}
		require.NoError(t, common.Unmarshal([]byte(post(path, "")), &history))
		require.Len(t, history.Data.Items, 6)
		for i, item := range history.Data.Items {
			if i < 2 {
				assert.EqualValues(t, 1, item.Amount)
				assert.Equal(t, "USD", item.AmountCurrency)
			} else {
				assert.Empty(t, item.AmountCurrency)
			}
		}
	}
	require.Len(t, payments, 6)
	expected := 7
	for i, notify := range payments {
		path, ack := "/epay/notify", "success"
		if strings.HasPrefix(notify, "{") {
			path, ack = "/bepusdt/notify", "ok"
		}
		for range 2 {
			require.Equal(t, ack, post(path, notify))
		}
		expected += []int{2500000, 5000000, 25000000, 2500000, 3354350, 3354350}[i]
		require.NoError(t, model.DB.First(&user, user.Id).Error)
		assert.Equal(t, expected, user.Quota)
	}
	legacy := model.TopUp{UserId: user.Id, Amount: 5, TradeNo: common.GetUUID(), Money: 5, Status: common.TopUpStatusPending, PaymentProvider: model.PaymentProviderEpay, PaymentMethod: "alipay"}
	require.NoError(t, legacy.Insert())
	newTrade := create("alipay", 5, "33.54", rateField)
	require.Regexp(t, "^USD[0-9a-f]{29}$", newTrade)
	for _, number := range []string{legacy.TradeNo, newTrade} {
		for range 2 {
			assert.Contains(t, post("/complete", fmt.Sprintf(`{"trade_no":%q}`, number)), `"success":true`)
		}
	}
	require.Equal(t, "success", post("/epay/notify", payments[6]))
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, expected+5*500000+5*3354350, user.Quota)
	require.NoError(t, model.DB.Model(&user).Update("quota", common.MaxWalletQuota-3354350).Error)
	assert.Contains(t, quote("1"), `"data":"6.71"`)
	assert.Contains(t, quote("2"), `"message":"error"`)
	require.NoError(t, model.DB.Model(&user).Update("quota", common.MaxWalletQuota-3354349).Error)
	assert.Contains(t, quote("1"), `"message":"error"`)
}

func TestUSDAccountFaceAmounts(t *testing.T) {
	setupEpayOrders(t)
	previousRate := operation_setting.USDExchangeRate
	t.Cleanup(func() { operation_setting.USDExchangeRate = previousRate })
	common.QuotaPerUnit, operation_setting.Price, operation_setting.USDExchangeRate = 3354350, 6.7087, 6.7087
	assert.Equal(t, 500000000000000, maxTokenQuota())
	user := model.User{Username: "face", Group: "default", Quota: 5000007, AffQuota: 500000}
	plan := model.SubscriptionPlan{Title: "Plan", Enabled: true, PriceAmount: 10, Currency: "USD", DurationUnit: model.SubscriptionDurationMonth, DurationValue: 1, TotalAmount: 5250000}
	require.NoError(t, model.DB.Create(&user).Error)
	require.NoError(t, model.DB.Create(&plan).Error)
	engine := gin.New()
	engine.POST("/pay", func(c *gin.Context) { c.Set("id", user.Id) }, SubscriptionRequestEpay)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/pay", strings.NewReader(fmt.Sprintf(`{"payment_method":"alipay","plan_id":%d}`, plan.Id)))
	req.Header.Set("Content-Type", "application/json")
	engine.ServeHTTP(w, req)
	var checkout struct{ Data map[string]string }
	require.NoError(t, common.Unmarshal(w.Body.Bytes(), &checkout))
	require.Equal(t, "10.00", checkout.Data["money"])
	require.NoError(t, model.PurchaseSubscriptionWithBalance(user.Id, plan.Id))
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, 7, user.Quota)
	var sub model.UserSubscription
	require.NoError(t, model.DB.Where("user_id = ?", user.Id).First(&sub).Error)
	assert.EqualValues(t, 5250000, sub.AmountTotal)
	assert.Error(t, user.TransferAffQuotaToQuota(499999))
	require.NoError(t, user.TransferAffQuotaToQuota(500000))
	require.NoError(t, model.DB.First(&user, user.Id).Error)
	assert.Equal(t, 500007, user.Quota)
	assert.Zero(t, user.AffQuota)
}
