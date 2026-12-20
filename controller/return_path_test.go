package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/stretchr/testify/assert"
)

func TestPaymentReturnPathUsesDefaultDashboardRoutes(t *testing.T) {
	previousAddress := system_setting.ServerAddress
	system_setting.ServerAddress = "https://dashboard.example.com/"
	t.Cleanup(func() { system_setting.ServerAddress = previousAddress })

	assert.Equal(
		t,
		"https://dashboard.example.com/wallet",
		paymentReturnPath("/wallet"),
	)
	assert.Equal(
		t,
		"https://dashboard.example.com/wallet?show_history=true",
		paymentReturnPath("/wallet?show_history=true"),
	)
}
