/**
 * Meta WhatsApp Business Embedded Signup v5 / v4 Helper
 * Clean, zero-dependency browser helper for launching FB.login and capturing WA_EMBEDDED_SIGNUP session metadata.
 */

export function buildEmbeddedSignupOptions({ configId, mode = 'coexistence', version = 'v5' }) {
  let extras;
  if (version === 'v5') {
    extras = { version: 'v5' };
    if (mode === 'cloud_api') {
      extras.features = [{ name: 'whatsapp_business_app_onboarding', enabled: false }];
    }
  } else {
    extras = { setup: {}, sessionInfoVersion: '3', version: 'v4' };
    if (mode === 'coexistence') {
      extras.featureType = 'whatsapp_business_app_onboarding';
    }
  }
  return {
    config_id: String(configId),
    response_type: 'code',
    override_default_response_type: true,
    extras
  };
}

export function listenEmbeddedSignupSession(onSession) {
  function handler(event) {
    if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') {
      return;
    }
    try {
      const parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (!parsed || parsed.type !== 'WA_EMBEDDED_SIGNUP') return;
      const d = parsed.data || {};
      if (
        parsed.event === 'FINISH' ||
        parsed.event === 'FINISH_ONLY_WABA' ||
        parsed.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
      ) {
        onSession({
          event: parsed.event,
          waba_id: d.waba_id || (d.messaging_account_ids && d.messaging_account_ids[0]) || '',
          phone_number_id: d.phone_number_id || '',
          business_id: d.business_id || '',
          is_on_biz_app: Boolean(d.is_on_biz_app || parsed.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING')
        });
      }
    } catch (_) {
      // Ignore unrelated non-JSON Facebook window telemetry
    }
  }
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}
