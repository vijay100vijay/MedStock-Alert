'use strict';

/*
 * Headless daily backup runner.
 * It stores only the user's Supabase refresh token and account routing data in
 * the Android app-private Background Runner KV store. Inventory bytes stay in
 * the encrypted cloud object; this runner never stores a plaintext inventory.
 */
(function () {
  const CACHE_KEY = 'medstock.cloudBackup.session.v1';
  const MAX_RESPONSE_CHARS = 20000;

  function readCache() {
    const result = CapacitorKV.get(CACHE_KEY);
    const raw = typeof result === 'string' ? result : result && result.value;
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }

  function writeCache(value) {
    CapacitorKV.set(CACHE_KEY, JSON.stringify(value));
  }

  function clearCache() {
    CapacitorKV.remove(CACHE_KEY);
  }

  function dailyPeriodKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return 'daily-' + year + '-' + month + '-' + day;
  }

  function normalizeBaseUrl(value) {
    const url = String(value || '').replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(url)) {
      throw new Error('Cloud backup endpoint is invalid.');
    }
    return url;
  }

  async function readJsonResponse(response, label) {
    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) throw new Error(label + ' returned an oversized response.');
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) { throw new Error(label + ' returned invalid JSON.'); }
    if (!response.ok) throw new Error(data.message || data.error_description || data.error || (label + ' failed (' + response.status + ').'));
    return data;
  }

  async function runDailyBackup() {
    const cache = readCache();
    if (!cache || !cache.refreshToken || !cache.userId || !cache.supabaseUrl || !cache.anonKey) {
      console.info('MedStock daily backup runner skipped: no signed-in account is cached.');
      return;
    }

    const baseUrl = normalizeBaseUrl(cache.supabaseUrl);
    const refreshResponse = await fetch(baseUrl + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: cache.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: cache.refreshToken })
    });
    const session = await readJsonResponse(refreshResponse, 'Google session refresh');
    if (!session.access_token || !session.refresh_token || !session.user || session.user.id !== cache.userId) {
      throw new Error('The cached Google account session could not be verified.');
    }
    if (session.user.app_metadata && session.user.app_metadata.provider !== 'google') {
      throw new Error('Only Google accounts can use automatic MedStock cloud backup.');
    }

    // Persist the rotated refresh token before the backup request, so a retry
    // after a process interruption can continue with the latest valid token.
    writeCache({
      userId: cache.userId,
      refreshToken: session.refresh_token,
      supabaseUrl: baseUrl,
      anonKey: cache.anonKey,
      updatedAt: new Date().toISOString()
    });

    const response = await fetch(baseUrl + '/functions/v1/medstock-daily-cloud-backup', {
      method: 'POST',
      headers: {
        apikey: cache.anonKey,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ period_key: dailyPeriodKey(new Date()) })
    });
    const result = await readJsonResponse(response, 'Daily cloud backup');
    console.info(result.created ? 'MedStock daily cloud backup completed.' : 'MedStock daily cloud backup checked: ' + String(result.reason || 'no new snapshot'));
    return result;
  }

  addEventListener('medstockCloudBackupCache', (resolve, reject, args) => {
    try {
      const details = args && args.details && typeof args.details === 'object' ? args.details : (args || {});
      const value = {
        userId: String(details.userId || ''),
        refreshToken: String(details.refreshToken || ''),
        supabaseUrl: String(details.supabaseUrl || ''),
        anonKey: String(details.anonKey || ''),
        updatedAt: new Date().toISOString()
      };
      if (!value.userId || !value.refreshToken || !value.supabaseUrl || !value.anonKey) {
        throw new Error('Required cloud backup session details are missing.');
      }
      normalizeBaseUrl(value.supabaseUrl);
      writeCache(value);
      resolve({ stored: true });
    } catch (error) {
      reject(error && error.message ? error.message : 'Could not cache the backup session.');
    }
  });

  addEventListener('medstockCloudBackupClear', (resolve) => {
    try { clearCache(); } finally { resolve({ cleared: true }); }
  });

  addEventListener('medstockCloudBackupTick', (resolve, reject) => {
    runDailyBackup().then(resolve).catch(error => {
      console.warn('MedStock automatic cloud backup will retry on the next background run:', error && error.message ? error.message : 'unknown error');
      reject(error && error.message ? error.message : 'Daily cloud backup failed.');
    });
  });
})();
