package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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

func TestParseEventsMediaMetadata(t *testing.T) {
	fixtures := []struct {
		kind                    string
		payload                 string
		id, mime, caption, text string
	}{
		{"image", `"image":{"id":"img1","mime_type":"image/jpeg","caption":"Photo 📷","sha256":"unused"}`, "img1", "image/jpeg", "Photo 📷", ""},
		{"audio", `"audio":{"id":"aud1","mime_type":"audio/ogg","voice":true}`, "aud1", "audio/ogg", "", ""},
		{"document", `"document":{"id":"doc1","mime_type":"application/pdf","caption":"Invoice","filename":"invoice.pdf"}`, "doc1", "application/pdf", "Invoice", ""},
		{"video", `"video":{"id":"vid1","mime_type":"video/mp4","caption":"Demo"}`, "vid1", "video/mp4", "Demo", ""},
		{"image", `"image":null`, "", "", "", ""},
		{"text", `"text":{"body":"Plain text"},"image":{"id":"ignore"}`, "", "", "", "Plain text"},
		{"sticker", `"sticker":{"id":"ignore"}`, "", "", "", ""},
		{"image", `"image":"malformed"`, "", "", "", ""},
		{"video", `"video":{"id":"vid2","mime_type":42,"caption":null}`, "vid2", "", "", ""},
	}
	for _, f := range fixtures {
		t.Run(f.kind+"/"+f.id, func(t *testing.T) {
			message := `{"id":"msg","from":"synthetic-sender","type":"` + f.kind + `","timestamp":"123",` + f.payload + `}`
			echo := `{"id":"echo","from":"synthetic-owner","to":"synthetic-recipient","type":"` + f.kind + `","timestamp":"123",` + f.payload + `}`
			raw := []byte(`{"entry":[{"id":"waba","changes":[{"field":"messages","value":{"metadata":{"phone_number_id":"pn"},"messages":[` + message + `]}},{"field":"smb_message_echoes","value":{"metadata":{"phone_number_id":"pn"},"message_echoes":[` + echo + `]}}]}]}`)
			events, err := parseEvents(raw)
			if err != nil || len(events) != 2 {
				t.Fatalf("expected two events: %v %v", events, err)
			}
			for i, event := range events {
				if event.MediaID != f.id || event.MimeType != f.mime || event.Caption != f.caption || event.Text != f.text {
					t.Fatalf("unexpected media/text fields: %+v", event)
				}
				if event.IsEcho != (i == 1) || event.MessageType != f.kind || event.WabaID != "waba" || event.PhoneNumberID != "pn" {
					t.Fatalf("unexpected routing fields: %+v", event)
				}
				if i == 0 && (event.EventType != "customer_message" || event.SenderID != "synthetic-sender" || event.MessageID != "msg") {
					t.Fatal(event)
				}
				if i == 1 && (event.EventType != "smb_message_echo" || event.SenderID != "synthetic-owner" || event.RecipientID != "synthetic-recipient" || event.MessageID != "echo") {
					t.Fatal(event)
				}
				raw, err := json.Marshal(event)
				if err != nil {
					t.Fatal(err)
				}
				var serialized map[string]interface{}
				if err := json.Unmarshal(raw, &serialized); err != nil {
					t.Fatal(err)
				}
				for key, expected := range map[string]string{"media_id": f.id, "mime_type": f.mime, "caption": f.caption} {
					actual, exists := serialized[key]
					if expected == "" && exists || expected != "" && actual != expected {
						t.Fatalf("unexpected %s: %v", key, actual)
					}
				}
			}
		})
	}
}
