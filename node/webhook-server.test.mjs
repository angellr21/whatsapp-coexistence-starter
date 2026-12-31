import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { normalizeMetaPayload, verifyMetaSignature } from './webhook-server.mjs';

function makeSig(raw, secret) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

test('verifyMetaSignature accepts valid HMAC and rejects tampering, wrong secrets, and malformed headers', () => {
  const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }), 'utf8');
  const secret = 'meta_secret_key';
  const valid = makeSig(raw, secret);

  assert.equal(verifyMetaSignature(raw, valid, secret), true);
  assert.equal(verifyMetaSignature(Buffer.from('{"tampered":1}', 'utf8'), valid, secret), false);
  assert.equal(verifyMetaSignature(raw, valid, 'other_secret'), false);
  assert.equal(verifyMetaSignature(raw, 'sha256=short', secret), false);
  assert.equal(verifyMetaSignature(raw, valid.replace('sha256=', ''), secret), false);
  assert.equal(verifyMetaSignature(raw, valid, ''), false);
});

test('normalizeMetaPayload parses inbound messages, interactive replies, BSUID, and Coexistence echoes', () => {
  const payload = {
    entry: [
      {
        id: 'waba_999',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: 'pn_111' },
              contacts: [{ wa_id: '584240000001', user_id: 'bsuid_contact_1', profile: { name: 'Ana' } }],
              messages: [
                {
                  id: 'wamid.btn1',
                  from: '584240000001',
                  type: 'interactive',
                  timestamp: '1797189001',
                  interactive: { button_reply: { title: 'Confirmar pedido' } },
                },
              ],
            },
          },
          {
            field: 'smb_message_echoes',
            value: {
              metadata: { phone_number_id: 'pn_111' },
              message_echoes: [
                {
                  id: 'wamid.echo2',
                  from: '584241111111',
                  to: '584240000001',
                  to_bsuid: 'bsuid_recip_2',
                  type: 'text',
                  timestamp: '1797189005',
                  text: { body: 'Listo, te enviamos el link.' },
                },
              ],
            },
          },
        ],
      },
    ],
  };

  const events = normalizeMetaPayload(payload);
  assert.equal(events.length, 2);

  assert.equal(events[0].event_type, 'customer_message');
  assert.equal(events[0].is_echo, false);
  assert.equal(events[0].sender_bsuid, 'bsuid_contact_1');
  assert.equal(events[0].sender_name, 'Ana');
  assert.equal(events[0].text, 'Confirmar pedido');

  assert.equal(events[1].event_type, 'smb_message_echo');
  assert.equal(events[1].is_echo, true);
  assert.equal(events[1].recipient_bsuid, 'bsuid_recip_2');
  assert.equal(events[1].text, 'Listo, te enviamos el link.');
});
