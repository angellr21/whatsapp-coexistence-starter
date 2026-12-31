# WhatsApp Business Coexistence & Cloud API Starter Kit (Node.js + Go)

> Production-ready, **zero-dependency** starter kit for official **Meta WhatsApp Business Platform Coexistence** (`Embedded Signup v5/v4`), timing-safe `HMAC-SHA256` (`X-Hub-Signature-256`) webhook verification, `smb_message_echoes` + **BSUID** parsing, and clean forwarding to **n8n / Make / AI agents**.

[![Meta WhatsApp Cloud API](https://img.shields.io/badge/Meta-WhatsApp_Cloud_API_v22.0-25D366?style=flat-square&logo=whatsapp&logoColor=white)](https://angellr21.com/conectar-whatsapp/)
[![CI](https://github.com/angellr21/whatsapp-coexistence-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/angellr21/whatsapp-coexistence-starter/actions/workflows/ci.yml)
[![Go](https://img.shields.io/badge/Go-Zero_Dependencies-00ADD8?style=flat-square&logo=go&logoColor=white)](./go/main.go)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B_Zero_Dependencies-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](./node/webhook-server.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-ADFF1C?style=flat-square)](./LICENSE)

---

## Why This Repo Exists

Developers and automation agencies building WhatsApp workflows (`n8n`, `Make`, custom AI assistants) hit the same four production blockers over and over:

1. **Account bans from unofficial wrappers** — Using reverse-engineered WhatsApp Web libraries puts client phone numbers at immediate restriction risk.
2. **Breaking Coexistence by calling `/register`** — Calling `POST /{phone_number_id}/register` on a number onboarded via **WhatsApp Business App Coexistence** disconnects the client's mobile app!
3. **Invalid `X-Hub-Signature-256` verification** — Parsing JSON before verifying the raw request bytes breaks HMAC signature validation and opens webhooks to spoofing.
4. **Missing `smb_message_echoes` & BSUID support** — Ignoring Coexistence echo events or assuming `wa_id` is always a plain phone number causes duplicate bot replies and breaks upcoming Meta **Business-Scoped User ID (BSUID)** payloads.

> **Don't want to spend weeks on Meta Business Verification, Tech Provider onboarding, and App Review?**
> Connect your own or your clients' WhatsApp Business numbers in **2 minutes** through our Verified Meta Tech Provider portal:
> **[Connect Official WhatsApp Business → angellr21.com/conectar-whatsapp](https://angellr21.com/conectar-whatsapp/)**

---

## Architecture

```mermaid
flowchart LR
  A[Client Browser] -->|Meta Embedded Signup v5/v4| B[Meta Authorization]
  B -->|OAuth Code + WA_EMBEDDED_SIGNUP| C[Your Backend Token Exchange]
  D[WhatsApp Business App + Cloud API] -->|Signed HTTPS POST + X-Hub-Signature-256| E[Webhook Server Node.js or Go]
  E -->|Timing-Safe HMAC Verify + Echo/BSUID Filter| F[n8n / Make / AI Agent]
```

---

## What's Included

| File | Stack | Purpose |
| --- | --- | --- |
| [`node/webhook-server.mjs`](./node/webhook-server.mjs) | Node.js 20+ (0 deps) | Raw-body `X-Hub-Signature-256` HMAC verification, Meta challenge handshake, Coexistence `smb_message_echoes` & BSUID normalization, optional forwarding to `n8n` / `Make` |
| [`go/main.go`](./go/main.go) | Go 1.22+ (0 deps) | Ultra-lightweight (<10 MB RAM) single-binary webhook verifier & `n8n` forwarder |
| [`frontend/embedded-signup-helper.js`](./frontend/embedded-signup-helper.js) | Vanilla JS | Clean `FB.login` Embedded Signup `v5`/`v4` payload builder + `WA_EMBEDDED_SIGNUP` cross-window listener |
| [`CHECKLIST-META-APP-REVIEW.md`](./CHECKLIST-META-APP-REVIEW.md) | Guide | Field-tested Meta Tech Provider & App Review checklist (JSSDK, domains, Coexistence rules, Privacy & Data Deletion) |
| [`.env.example`](./.env.example) | Config | Required environment variables (zero hardcoded secrets) |

---

## Quick Start

### Option 1: Node.js (Zero Dependencies)

```bash
cp .env.example .env
export WHATSAPP_VERIFY_TOKEN="your_verify_token"
export META_APP_SECRET="your_meta_app_secret"
export FORWARD_WEBHOOK_URL="https://your-n8n-instance.example/webhook/whatsapp" # optional
node node/webhook-server.mjs
```

### Option 2: Go Single Binary (Zero Dependencies)

```bash
cd go
WHATSAPP_VERIFY_TOKEN="your_verify_token" \
META_APP_SECRET="your_meta_app_secret" \
FORWARD_WEBHOOK_URL="https://your-n8n-instance.example/webhook/whatsapp" \
go run .
```

### Connecting to n8n / Make

1. Point your Meta App Webhook URL to `https://your-domain.com/webhook` (served by Node or Go above).
2. Subscribe to `messages`, `smb_message_echoes`, and `history`.
3. Set `FORWARD_WEBHOOK_URL` to your `n8n` Webhook node URL.
4. Every verified incoming customer message and mobile-app echo arrives as a clean, normalized JSON event:

```json
{
  "event_type": "customer_message",
  "waba_id": "123456789012345",
  "phone_number_id": "987654321098765",
  "sender_id": "584240000000",
  "sender_bsuid": null,
  "message_id": "wamid.HBg...",
  "message_type": "text",
  "text": "Hi, what are your hours?",
  "is_echo": false,
  "timestamp": "1797189000"
}
```

---

### Running Tests

```bash
# Node.js 20+
node --test node/webhook-server.test.mjs

# Go 1.22+
cd go && go vet ./... && go test -race -v ./...
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) if you want to add new Meta webhook event normalizers or examples.

---

## Critical Meta Coexistence Rules (Avoid Breaking Client Phones!)

| Rule | Why It Matters |
| --- | --- |
| **Never call `/register` in Coexistence** | Calling `POST /{phone_number_id}/register` when `is_on_biz_app === true` kicks the user out of their WhatsApp Business mobile app. Only call `/subscribed_apps`. |
| **Enable JSSDK Login in Meta Dashboard** | Under *Facebook Login for Business → Settings*, enable *"Login with the JavaScript SDK"* and whitelist your exact HTTPS domain. |
| **Verify raw bytes for `X-Hub-Signature-256`** | Always compute `HMAC-SHA256(app_secret, rawBodyBytes)` using constant-time comparison before `JSON.parse()`. |
| **Distinguish `smb_message_echoes`** | Messages sent manually by a human from the client's phone arrive as echoes (`is_echo: true`). Never trigger your AI bot on echoes or you'll create infinite loops! |

---

## Need Managed Onboarding or Agency Turnkey Deployment?

Maintained by **[ANGELLR21](https://angellr21.com/)** — Verified **Meta Tech Provider** (Ángel Armando López Ramírez).

- **Connect a WhatsApp Business Line in 2 Minutes:** [angellr21.com/conectar-whatsapp](https://angellr21.com/conectar-whatsapp/)
- **Agency Partnerships & Turnkey Infrastructure:** [angellr21.com/evaluacion](https://angellr21.com/evaluacion/)
- **Corporate Email:** `angel@angellr21.com`

---

## License

MIT License — see [LICENSE](./LICENSE).
