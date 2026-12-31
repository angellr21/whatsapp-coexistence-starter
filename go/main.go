package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

type NormalizedEvent struct {
	EventType     string `json:"event_type"`
	WabaID        string `json:"waba_id"`
	PhoneNumberID string `json:"phone_number_id"`
	SenderID      string `json:"sender_id"`
	SenderBSUID   string `json:"sender_bsuid,omitempty"`
	RecipientID   string `json:"recipient_id,omitempty"`
	MessageID     string `json:"message_id"`
	MessageType   string `json:"message_type"`
	Text          string `json:"text"`
	MediaID       string `json:"media_id,omitempty"`
	MimeType      string `json:"mime_type,omitempty"`
	Caption       string `json:"caption,omitempty"`
	IsEcho        bool   `json:"is_echo"`
	Timestamp     string `json:"timestamp"`
}

type mediaAttachment struct {
	ID       string `json:"id"`
	MimeType string `json:"mime_type"`
	Caption  string `json:"caption"`
}

type messageMedia struct {
	Image    json.RawMessage `json:"image"`
	Audio    json.RawMessage `json:"audio"`
	Document json.RawMessage `json:"document"`
	Video    json.RawMessage `json:"video"`
}

func (m messageMedia) attachment(kind string) mediaAttachment {
	var raw json.RawMessage
	switch kind {
	case "image":
		raw = m.Image
	case "audio":
		raw = m.Audio
	case "document":
		raw = m.Document
	case "video":
		raw = m.Video
	default:
		return mediaAttachment{}
	}
	// Optional malformed attachment metadata must not discard the entire message.
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return mediaAttachment{}
	}
	var result mediaAttachment
	_ = json.Unmarshal(fields["id"], &result.ID)
	_ = json.Unmarshal(fields["mime_type"], &result.MimeType)
	_ = json.Unmarshal(fields["caption"], &result.Caption)
	return result
}

func verifySignature(raw []byte, header, secret string) bool {
	if secret == "" || !strings.HasPrefix(header, "sha256=") {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(raw)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(header), []byte(expected))
}

func parseEvents(raw []byte) ([]NormalizedEvent, error) {
	var body struct {
		Entry []struct {
			ID      string `json:"id"`
			Changes []struct {
				Field string `json:"field"`
				Value struct {
					Metadata struct {
						PhoneNumberID string `json:"phone_number_id"`
					} `json:"metadata"`
					Messages []struct {
						messageMedia
						ID        string `json:"id"`
						From      string `json:"from"`
						FromBSUID string `json:"from_bsuid"`
						Type      string `json:"type"`
						Timestamp string `json:"timestamp"`
						Text      struct {
							Body string `json:"body"`
						} `json:"text"`
					} `json:"messages"`
					MessageEchoes []struct {
						messageMedia
						ID        string `json:"id"`
						From      string `json:"from"`
						To        string `json:"to"`
						Type      string `json:"type"`
						Timestamp string `json:"timestamp"`
						Text      struct {
							Body string `json:"body"`
						} `json:"text"`
					} `json:"message_echoes"`
				} `json:"value"`
			} `json:"changes"`
		} `json:"entry"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, err
	}
	var out []NormalizedEvent
	for _, entry := range body.Entry {
		for _, ch := range entry.Changes {
			pid := ch.Value.Metadata.PhoneNumberID
			if ch.Field == "messages" {
				for _, m := range ch.Value.Messages {
					media := m.attachment(m.Type)
					out = append(out, NormalizedEvent{
						EventType:     "customer_message",
						WabaID:        entry.ID,
						PhoneNumberID: pid,
						SenderID:      m.From,
						SenderBSUID:   m.FromBSUID,
						MessageID:     m.ID,
						MessageType:   m.Type,
						Text:          m.Text.Body,
						MediaID:       media.ID,
						MimeType:      media.MimeType,
						Caption:       media.Caption,
						IsEcho:        false,
						Timestamp:     m.Timestamp,
					})
				}
			}
			if ch.Field == "smb_message_echoes" {
				for _, e := range ch.Value.MessageEchoes {
					media := e.attachment(e.Type)
					out = append(out, NormalizedEvent{
						EventType:     "smb_message_echo",
						WabaID:        entry.ID,
						PhoneNumberID: pid,
						SenderID:      e.From,
						RecipientID:   e.To,
						MessageID:     e.ID,
						MessageType:   e.Type,
						Text:          e.Text.Body,
						MediaID:       media.ID,
						MimeType:      media.MimeType,
						Caption:       media.Caption,
						IsEcho:        true,
						Timestamp:     e.Timestamp,
					})
				}
			}
		}
	}
	return out, nil
}

func forwardAsync(events []NormalizedEvent, targetURL, secret string) {
	if targetURL == "" || len(events) == 0 {
		return
	}
	client := &http.Client{Timeout: 8 * time.Second}
	for _, ev := range events {
		buf, _ := json.Marshal(ev)
		req, err := http.NewRequest(http.MethodPost, targetURL, bytes.NewReader(buf))
		if err != nil {
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		if secret != "" {
			req.Header.Set("X-Webhook-Secret", secret)
		}
		resp, err := client.Do(req)
		if err != nil {
			log.Printf("[forward] error: %v", err)
			continue
		}
		resp.Body.Close()
	}
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3080"
	}
	verifyToken := os.Getenv("WHATSAPP_VERIFY_TOKEN")
	appSecret := os.Getenv("META_APP_SECRET")
	forwardURL := os.Getenv("FORWARD_WEBHOOK_URL")
	forwardSecret := os.Getenv("FORWARD_WEBHOOK_SECRET")

	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"ok":true,"service":"whatsapp-coexistence-webhook-go"}`))
	})
	mux.HandleFunc("/webhook", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			q := r.URL.Query()
			if q.Get("hub.mode") == "subscribe" && verifyToken != "" && q.Get("hub.verify_token") == verifyToken {
				w.Header().Set("Content-Type", "text/plain")
				w.WriteHeader(http.StatusOK)
				w.Write([]byte(q.Get("hub.challenge")))
				return
			}
			http.Error(w, "Verification failed", http.StatusForbidden)
		case http.MethodPost:
			raw, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
			if err != nil {
				http.Error(w, "Read error", http.StatusBadRequest)
				return
			}
			if !verifySignature(raw, r.Header.Get("X-Hub-Signature-256"), appSecret) {
				http.Error(w, `{"ok":false,"error":"Invalid X-Hub-Signature-256"}`, http.StatusUnauthorized)
				return
			}
			events, err := parseEvents(raw)
			if err != nil {
				http.Error(w, `{"ok":false,"error":"Invalid JSON"}`, http.StatusBadRequest)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "accepted": len(events)})
			if len(events) > 0 {
				go forwardAsync(events, forwardURL, forwardSecret)
			}
		default:
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
	})

	log.Printf("[whatsapp-coexistence-starter-go] Listening on :%s/webhook", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
