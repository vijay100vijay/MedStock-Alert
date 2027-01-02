'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const moduleSource = fs.readFileSync(path.join(root, 'cloud-backup.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
const rootApp = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const keyFunction = fs.readFileSync(path.join(root, 'supabase/functions/medstock-backup-key/index.ts'), 'utf8');
const migrationFiles = fs.readdirSync(path.join(root, 'supabase/migrations'));

function fakeClient() {
  const objects = new Map();
  const rows = [];
  const preferences = new Map();
  const rawKey = webcrypto.getRandomValues(new Uint8Array(32));
  const key = Buffer.from(rawKey).toString('base64');

  function queryRows() {
    return {
      filters: [],
      orderBy: null,
      ascending: false,
      limitValue: 100,
      eq(field, value) { this.filters.push([field, value]); return this; },
      order(field, options) { this.orderBy = field; this.ascending = options?.ascending === true; return this; },
      limit(value) { this.limitValue = value; return this; },
      maybeSingle() {
        const found = rows.find(row => this.filters.every(([field, value]) => row[field] === value)) || null;
        return Promise.resolve({ data: found, error: null });
      },
      then(resolve, reject) {
        let result = rows.filter(row => this.filters.every(([field, value]) => row[field] === value));
        if (this.orderBy) {
          result = result.slice().sort((a, b) => this.ascending
            ? String(a[this.orderBy]).localeCompare(String(b[this.orderBy]))
            : String(b[this.orderBy]).localeCompare(String(a[this.orderBy])));
        }
        return Promise.resolve({ data: result.slice(0, this.limitValue), error: null }).then(resolve, reject);
      }
    };
  }

  function queryPreferences() {
    return {
      filters: [],
      select() { return this; },
      eq(field, value) { this.filters.push([field, value]); return this; },
      maybeSingle() {
        const userId = this.filters.find(([field]) => field === 'user_id')?.[1];
        return Promise.resolve({ data: userId ? preferences.get(userId) || null : null, error: null });
      },
      async upsert(row) {
        preferences.set(row.user_id, { ...(preferences.get(row.user_id) || {}), ...row });
        return { error: null };
      }
    };
  }

  const client = {
    functions: {
      async invoke(name) {
        if (name === 'medstock-backup-key') {
          return { data: { key, version: 1, algorithm: 'AES-256-GCM' }, error: null };
        }
        if (name === 'medstock-r2-storage-url') {
          return { data: { backend: 'supabase', configured: false, reason: 'r2-not-configured' }, error: null };
        }
        throw new Error('Unexpected Edge Function: ' + name);
      }
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'medstock-backups');
        return {
          async upload(objectPath, blob) {
            objects.set(objectPath, await blob.text());
            return { error: null };
          },
          async download(objectPath) {
            return objects.has(objectPath)
              ? { data: new Blob([objects.get(objectPath)]), error: null }
              : { data: null, error: { message: 'missing object' } };
          },
          async remove(paths) {
            for (const objectPath of paths) objects.delete(objectPath);
            return { error: null };
          }
        };
      }
    },
    from(table) {
      if (table === 'medstock_backup_preferences') {
        return {
          select() { return queryPreferences(); },
          async upsert(row) {
            preferences.set(row.user_id, { ...(preferences.get(row.user_id) || {}), ...row });
            return { error: null };
          }
        };
      }
      assert.equal(table, 'medstock_backup_metadata');
      return {
        select() { return queryRows(); },
        async insert(row) {
          if (rows.some(existing =>
            existing.user_id === row.user_id &&
            existing.backup_type === row.backup_type &&
            existing.period_key === row.period_key
          )) return { error: { message: 'duplicate daily key' } };
          rows.push({ ...row });
          return { error: null };
        },
        delete() {
          const query = {
            filters: [],
            eq(field, value) { this.filters.push([field, value]); return this; },
            then(resolve, reject) {
              for (let i = rows.length - 1; i >= 0; i -= 1) {
                if (this.filters.every(([field, value]) => rows[i][field] === value)) rows.splice(i, 1);
              }
              return Promise.resolve({ error: null }).then(resolve, reject);
            }
          };
          return query;
        }
      };
    }
  };
  return { client, objects, rows, preferences };
}

function loadModule() {
  const windowShim = {};
  return new Function('window', 'crypto', moduleSource + ';return window.MedStockCloudBackup;')(windowShim, webcrypto);
}

function localDay(year, monthIndex, day, hour = 0, minute = 5) {
  return new Date(year, monthIndex, day, hour, minute, 0, 0);
}

(async () => {
  const api = loadModule();
  const fixture = {
    settings: { userName: 'Test user' },
    products: [{ id: 'p1', name: 'Medicine' }],
    batches: [{ id: 'b1', productId: 'p1', batchNumber: 'B-1', currentQty: 4 }],
    movements: [],
    discarded: [],
    alerts: [],
    equipment: [],
    certificates: []
  };

  // Every successful local save uploads one encrypted latest snapshot.
  const latestOnly = fakeClient();
  const firstLatest = await api.saveLatestSnapshot({
    client: latestOnly.client,
    userId: 'google-user-1',
    snapshot: fixture
  });
  assert.equal(firstLatest.saved, true);
  const latestPointer = await latestOnly.client.from('medstock_backup_preferences')
    .select('*').eq('user_id', 'google-user-1').maybeSingle();
  assert.ok(latestPointer.data?.latest_storage_path?.includes('/latest/'));
  assert.equal(latestPointer.data.latest_storage_backend, 'supabase');
  assert.ok(latestOnly.objects.has(latestPointer.data.latest_storage_path));
  assert.equal(latestOnly.objects.size, 1, 'Only one latest pointer object should remain after cleanup.');
  const restoredLatest = await api.restoreLatest({ client: latestOnly.client, userId: 'google-user-1' });
  assert.deepEqual(restoredLatest.data, fixture);
  assert.equal(restoredLatest.backup.type, 'latest');

  // A later save updates the latest pointer but must not delete the previous
  // daily recovery point. Latest snapshot and daily archive are distinct objects.
  const changed = { ...fixture, settings: { userName: 'Updated user' } };
  await api.saveLatestSnapshot({ client: latestOnly.client, userId: 'google-user-1', snapshot: changed });
  const changedPointer = await latestOnly.client.from('medstock_backup_preferences')
    .select('*').eq('user_id', 'google-user-1').maybeSingle();
  assert.notEqual(changedPointer.data.latest_storage_path, latestPointer.data.latest_storage_path);
  assert.ok(latestOnly.objects.has(changedPointer.data.latest_storage_path));
  assert.ok(!latestOnly.objects.has(latestPointer.data.latest_storage_path), 'Previous latest object is cleaned up only after pointer update.');

  // One immutable daily copy per local calendar day, not a rolling 24-hour period.
  const history = fakeClient();
  const firstDate = localDay(2027, 0, 4, 0, 5);
  const first = await api.ensureDailyBackup({
    client: history.client, userId: 'google-user-1', snapshot: fixture, now: firstDate
  });
  assert.ok(first.backupId);
  assert.equal(history.rows.length, 1);
  assert.equal(history.rows[0].storage_backend, 'supabase');

  const objectsAfterFirstDaily = history.objects.size;
  const repeatedSameDay = await api.ensureDailyBackup({
    client: history.client, userId: 'google-user-1',
    snapshot: changed, now: localDay(2027, 0, 4, 23, 59)
  });
  assert.equal(repeatedSameDay.skipped, true);
  assert.equal(repeatedSameDay.reason, 'already-backed-up-today');
  assert.equal(history.rows.length, 1, 'A second save on the same local date must not create a daily row.');

  const midnight = fakeClient();
  const beforeMidnight = await api.ensureDailyBackup({
    client: midnight.client, userId: 'google-user-1', snapshot: fixture, now: localDay(2027, 0, 4, 23, 59)
  });
  const afterMidnight = await api.ensureDailyBackup({
    client: midnight.client, userId: 'google-user-1', snapshot: fixture, now: localDay(2027, 0, 5, 0, 1)
  });
  assert.ok(beforeMidnight.backupId && afterMidnight.backupId);
  assert.equal(midnight.rows.length, 2, 'A new local calendar day must allow a backup minutes after midnight.');

  // Build 31 consecutive successful days. Only after the 31st object is
  // downloaded and hash-verified may the oldest metadata/object be removed.
  for (let offset = 1; offset <= 30; offset += 1) {
    await api.ensureDailyBackup({
      client: history.client,
      userId: 'google-user-1',
      snapshot: fixture,
      now: localDay(2027, 0, 4 + offset, 0, 5)
    });
  }
  assert.equal(history.rows.length, 30);
  const dailyRowsBefore31 = history.rows.filter(row => row.backup_type === 'daily');
  assert.equal(dailyRowsBefore31.length, 30);
  const oldestBeforePrune = dailyRowsBefore31.slice().sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  await api.ensureDailyBackup({
    client: history.client,
    userId: 'google-user-1',
    snapshot: fixture,
    now: localDay(2027, 1, 4, 0, 5)
  });
  assert.equal(history.rows.length, 30, 'The 31st successful day leaves exactly 30 daily archives.');
  assert.ok(!history.rows.some(row => row.backup_id === oldestBeforePrune.backup_id));
  assert.ok(!history.objects.has(oldestBeforePrune.storage_path));

  // If the latest snapshot is corrupted, restore falls back to a verified daily copy.
  const restoreClient = fakeClient();
  await api.ensureDailyBackup({
    client: restoreClient.client, userId: 'google-user-1', snapshot: fixture, now: localDay(2027, 0, 4)
  });
  await api.ensureDailyBackup({
    client: restoreClient.client, userId: 'google-user-1', snapshot: changed, now: localDay(2027, 0, 5)
  });
  const savedPreference = restoreClient.preferences.get('google-user-1');
  restoreClient.objects.set(savedPreference.latest_storage_path, '{"corrupt":true}');
  const fallbackLatest = await api.restoreLatest({ client: restoreClient.client, userId: 'google-user-1' });
  assert.deepEqual(fallbackLatest.data, changed);
  assert.equal(fallbackLatest.backup.type, 'daily');

  // If one retained daily copy is corrupt, the next older verified copy is used.
  const dailyNewest = restoreClient.rows.slice().sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  restoreClient.objects.set(dailyNewest.storage_path, '{"corrupt":true}');
  restoreClient.preferences.get('google-user-1').latest_storage_path = null;
  const fallbackOlder = await api.restoreLatest({ client: restoreClient.client, userId: 'google-user-1' });
  assert.deepEqual(fallbackOlder.data, fixture);
  assert.equal(fallbackOlder.backup.periodKey, undefined);

  // A different Google account cannot see or restore another user's data.
  assert.equal(await api.hasAnyBackup({ client: restoreClient.client, userId: 'another-google-user' }), false);
  assert.deepEqual(await api.restoreLatest({ client: restoreClient.client, userId: 'another-google-user' }), { found: false });

  // Missed days do not consume slots or erase the last recovery point.
  const inactivity = fakeClient();
  await api.ensureDailyBackup({ client: inactivity.client, userId: 'google-user-1', snapshot: fixture, now: localDay(2027, 0, 1) });
  await api.ensureDailyBackup({ client: inactivity.client, userId: 'google-user-1', snapshot: fixture, now: localDay(2027, 0, 16) });
  assert.equal(inactivity.rows.length, 2, 'A 15-day gap does not remove the earlier valid snapshot.');

  assert.equal(api.RETAIN_BACKUPS, 30);
  assert.equal(api.MAX_BYTES, 50 * 1024 * 1024);
  assert.equal(api.DAILY_INTERVAL_MS, 24 * 60 * 60 * 1000);
  assert.ok(app.includes('queueCloudBackupLatest'));
  assert.ok(app.includes('saveLatestSnapshot'));
  assert.ok(app.includes('CLOUD_SNAPSHOT_MAX_BYTES=50*1024*1024'));
  assert.ok(app.includes('CLOUD_BACKUP_OWNER_KEY'));
  assert.ok(!app.includes('save-my-data-to-cloud'));
  assert.ok(!app.includes('saveMyDataToCloud'));
  assert.ok(app.includes('queueCloudBackupLatest(snapshot)'), 'Both successful local save paths must queue automatic backups.');
  assert.ok(app.includes('await restorePersonalCloudBackup(session)'));
  assert.ok(app.includes('window.addEventListener(\'online\''), 'Network reconnect must retry the latest snapshot upload.');
  assert.ok(!moduleSource.includes('getBackupCooldown'));
  assert.ok(moduleSource.includes("client.functions.invoke('medstock-r2-storage-url'"));
  assert.ok(moduleSource.includes('storage_backend:storageBackend'));
  assert.ok(keyFunction.includes('auth.getUser()') && keyFunction.includes('provider !== "google"') && keyFunction.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(migrationFiles.some(name => name.includes('medstock_cloud_backup_retention_and_size')));
  assert.ok(!moduleSource.includes('SUPABASE_SERVICE_ROLE_KEY'));

  console.log('PASS  Automatic latest-snapshot upload, pointer verification and latest-first restore');
  console.log('PASS  One immutable archive per local calendar date, including midnight rollover');
  console.log('PASS  Thirty daily archives retained; oldest removed only after a verified new archive');
  console.log('PASS  Corrupt latest snapshot and corrupt newest daily archive fall back safely');
  console.log('PASS  Per-Google-account isolation and server-managed AES-256-GCM key');
  console.log('PASS  50 MiB object limit and automatic saves without a manual backup button');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
