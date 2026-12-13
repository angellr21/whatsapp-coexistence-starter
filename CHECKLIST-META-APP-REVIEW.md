# Meta WhatsApp Business Coexistence & App Review Checklist

Field-tested checklist used in production at [ANGELLR21](https://angellr21.com/conectar-whatsapp/).

## 1. Meta App Dashboard Configuration
- [ ] Business Portfolio verified in Meta Business Settings.
- [ ] **Facebook Login for Business** → **Settings**:
  - Enable **Login with the JavaScript SDK = Yes**.
  - Add your exact HTTPS origin (`https://your-domain.com`) to **Allowed Domains for the JavaScript SDK**.
  - Add your exact onboarding page URL to **Valid OAuth Redirect URIs**.
- [ ] Create a **Facebook Login for Business Configuration** (`config_id`) with WhatsApp permissions (`whatsapp_business_management`, `whatsapp_business_messaging`).

## 2. Backend Token Exchange & Coexistence Guard
- [ ] Exchange the short-lived `code` from `FB.login` server-to-server via `GET /{graph_version}/oauth/access_token`.
- [ ] Subscribe the WABA to your app via `POST /{waba_id}/subscribed_apps`.
- [ ] **CRITICAL:** Check `is_on_biz_app` from `WA_EMBEDDED_SIGNUP`. If `true` (Coexistence), **DO NOT** call `POST /{phone_number_id}/register` or you will disconnect the client's WhatsApp Business mobile app.

## 3. Webhook Security & Compliance
- [ ] Serve your webhook over HTTPS TLS 1.2+ with `< 500ms` ACK.
- [ ] Validate `X-Hub-Signature-256` using constant-time comparison over raw request bytes.
- [ ] Subscribe to `messages`, `smb_message_echoes`, and `history`.
- [ ] Ignore `smb_message_echoes` inside AI auto-reply loops so manual replies from the phone do not trigger bot responses.
- [ ] Publish live **Privacy Policy**, **Terms of Service**, and **User Data Deletion Callback** URLs.

---

Need turnkey verified onboarding right now? Connect in 2 minutes at **[angellr21.com/conectar-whatsapp](https://angellr21.com/conectar-whatsapp/)**.
