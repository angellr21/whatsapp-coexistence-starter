# Contributing to `whatsapp-coexistence-starter`

Contributions that improve Meta WhatsApp Business Platform Coexistence coverage, webhook security, and `n8n` / `Make` / AI agent integrations are very welcome.

## Development & Tests
Run both zero-dependency suites locally before opening a pull request:

```bash
# Node.js 20+
node --test node/webhook-server.test.mjs

# Go 1.22+
cd go && go vet ./... && go test -race -v ./...
```

## Guidelines
- Keep **zero external runtime dependencies** in both `node/` and `go/`.
- Never commit real Meta App Secrets, access tokens, or phone numbers.
- Preserve strict raw-body `X-Hub-Signature-256` constant-time HMAC verification and Coexistence `smb_message_echoes` separation (`is_echo: true`).
- Collaborative pull requests with `Co-authored-by:` trailers are always welcome.
