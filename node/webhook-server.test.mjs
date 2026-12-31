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

test('normalizes media attachments in both message channels without altering text or routing', () => {
  const fixtures = [
    { type: 'image', image: { id: 'img1', mime_type: 'image/jpeg', caption: 'Photo 📷', sha256: 'unused' } },
    { type: 'audio', audio: { id: 'aud1', mime_type: 'audio/ogg', voice: true } },
    { type: 'document', document: { id: 'doc1', mime_type: 'application/pdf', caption: 'Invoice', filename: 'invoice.pdf' } },
    { type: 'video', video: { id: 'vid1', mime_type: 'video/mp4', caption: 'Demo' } },
    { type: 'image' },
    { type: 'text', text: { body: 'Plain text' }, image: { id: 'ignore' } },
    { type: 'sticker', sticker: { id: 'ignore' } },
    { type: 'image', image: 'malformed' },
    { type: 'video', video: { id: 'vid2', mime_type: 42, caption: null } },
  ];
  const messages = fixtures.map((item, i) => ({ ...item, id: 'msg' + i, from: 'synthetic-sender', timestamp: '123' }));
  const echoes = fixtures.map((item, i) => ({ ...item, id: 'echo' + i, from: 'synthetic-owner', to: 'synthetic-recipient', timestamp: '123' }));
  const events = normalizeMetaPayload({ entry: [{ id: 'waba', changes: [
    { field: 'messages', value: { metadata: { phone_number_id: 'pn' }, messages } },
    { field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'pn' }, message_echoes: echoes } },
  ] }] });
  assert.equal(events.length, fixtures.length * 2);
  for (let i = 0; i < events.length; i++) {
    const index = i % fixtures.length;
    const event = events[i];
    const echo = i >= fixtures.length;
    assert.equal(event.event_type, echo ? 'smb_message_echo' : 'customer_message');
    assert.equal(event.is_echo, echo);
    assert.equal(event.message_id, (echo ? 'echo' : 'msg') + index);
    assert.equal(event.sender_id, echo ? 'synthetic-owner' : 'synthetic-sender');
    if (echo) assert.equal(event.recipient_id, 'synthetic-recipient');
    assert.equal(event.text, index === 5 ? 'Plain text' : '');
    const expected = fixtures[index][fixtures[index].type];
    if (index < 4) {
      assert.equal(event.media_id, expected.id);
      assert.equal(event.mime_type, expected.mime_type);
      assert.equal(event.caption, expected.caption);
    } else if (index === 8) {
      assert.equal(event.media_id, 'vid2');
      assert.equal(Object.hasOwn(event, 'mime_type'), false);
      assert.equal(Object.hasOwn(event, 'caption'), false);
    } else {
      for (const key of ['media_id', 'mime_type', 'caption']) assert.equal(Object.hasOwn(event, key), false);
    }
    if (index === 1) assert.equal(Object.hasOwn(event, 'caption'), false);
    for (const key of ['sha256', 'filename', 'voice']) assert.equal(Object.hasOwn(event, key), false);
  }
});
