package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
)

func signPayload(raw []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(raw)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func TestVerifySignature(t *testing.T) {
	raw := []byte(`{"object":"whatsapp_business_account","entry":[]}`)
	secret := "test_meta_app_secret"
	valid := signPayload(raw, secret)

	if !verifySignature(raw, valid, secret) {
		t.Fatalf("expected valid signature to pass")
	}
	if verifySignature([]byte(`{"tampered":true}`), valid, secret) {
		t.Fatalf("expected tampered body to fail verification")
	}
	if verifySignature(raw, valid, "wrong_secret") {
		t.Fatalf("expected wrong secret to fail verification")
	}
	if verifySignature(raw, valid[len("sha256="):], secret) {
		t.Fatalf("expected signature without sha256= prefix to fail")
	}
	if verifySignature(raw, valid, "") {
		t.Fatalf("expected empty secret to fail")
	}
}

func TestParseEventsCustomerAndEcho(t *testing.T) {
	payload := []byte(`{
	  "object": "whatsapp_business_account",
	  "entry": [
	    {
	      "id": "waba_123",
	      "changes": [
	        {
	          "field": "messages",
	          "value": {
	            "metadata": { "phone_number_id": "pn_456" },
	            "messages": [
	              {
	                "id": "wamid.cust1",
	                "from": "584240000000",
	                "from_bsuid": "bsuid_user_99",
	                "type": "text",
	                "timestamp": "1797189000",
	                "text": { "body": "Hola, horarios?" }
	              }
	            ]
	          }
	        },
	        {
	          "field": "smb_message_echoes",
	          "value": {
	            "metadata": { "phone_number_id": "pn_456" },
	            "message_echoes": [
	              {
	                "id": "wamid.echo1",
	                "from": "584241111111",
	                "to": "584240000000",
	                "type": "text",
	                "timestamp": "1797189010",
	                "text": { "body": "Abrimos a las 9am" }
	              }
	            ]
	          }
	        }
	      ]
	    }
	  ]
	}`)

	events, err := parseEvents(payload)
	if err != nil {
		t.Fatalf("parseEvents failed: %v", err)
	}
	if len(events) != 2 {
		t.Fatalf("expected 2 normalized events, got %d", len(events))
	}

	cust := events[0]
	if cust.EventType != "customer_message" || cust.IsEcho {
		t.Fatalf("unexpected customer event: %+v", cust)
	}
	if cust.SenderBSUID != "bsuid_user_99" || cust.Text != "Hola, horarios?" {
		t.Fatalf("expected BSUID and text preserved, got %+v", cust)
	}

	echo := events[1]
	if echo.EventType != "smb_message_echo" || !echo.IsEcho {
		t.Fatalf("unexpected echo event: %+v", echo)
	}
	if echo.RecipientID != "584240000000" || echo.Text != "Abrimos a las 9am" {
		t.Fatalf("expected echo recipient and text preserved, got %+v", echo)
	}
}

func TestParseEventsRejectsInvalidJSON(t *testing.T) {
	if _, err := parseEvents([]byte(`{not-json`)); err == nil {
		t.Fatalf("expected invalid JSON to return error")
	}
}
