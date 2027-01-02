'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const moduleSource = fs.readFileSync(path.join(root, 'cloud-backup.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
const migrationFiles = fs.readdirSync(path.join(root, 'supabase/migrations'));
const keyFunction = fs.readFileSync(path.join(root, 'supabase/functions/medstock-backup-key/index.ts'), 'utf8');

function fakeClient() {
  const objects = new Map();
  const rows = [];
  const preferences = new Map();
  const key = Buffer.from(webcrypto.getRandomValues(new Uint8Array(32))).toString('base64');
  const client = {
    functions: {
      async invoke(name) {
        if (name === 'medstock-backup-key') return { data: { key, version: 1, algorithm: 'AES-256-GCM' }, error: null };
        if (name === 'medstock-r2-storage-url') return { data: { backend: 'supabase', configured: false, reason: 'r2-not-configured' }, error: null };
        throw new Error('Unexpected Edge Function: ' + name);
      }
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'medstock-backups');
        return {
          async upload(objectPath, blob) { objects.set(objectPath, await blob.text()); return { error: null }; },
          async download(objectPath) { return objects.has(objectPath) ? { data: new Blob([objects.get(objectPath)]), error: null } : { data: null, error: { message: 'missing' } }; },
          async remove(paths) { paths.forEach(objectPath => objects.delete(objectPath)); return { error: null }; }
        };
      }
    },
    from(table) {
      if (table === 'medstock_backup_preferences') {
        return {
          select() {
            const query = {
              filters: [],
              eq(field, value) { this.filters.push([field, value]); return this; },
              maybeSingle() {
                const owner = this.filters.find(([field]) => field === 'user_id')?.[1];
                return Promise.resolve({ data: owner ? preferences.get(owner) || null : null, error: null });
              }
            };
            return query;
          },
          async upsert(row) { preferences.set(row.user_id, { ...(preferences.get(row.user_id) || {}), ...row }); return { error: null }; }
        };
      }
      assert.equal(table, 'medstock_backup_metadata');
      return {
        select() {
          const query = {
            filters: [], orderBy: null, ascending: false, limitValue: 100,
            eq(field, value) { this.filters.push([field, value]); return this; },
            order(field, options) { this.orderBy = field; this.ascending = options?.ascending === true; return this; },
            limit(value) { this.limitValue = value; return this; },
            maybeSingle() { return Promise.resolve({ data: rows.find(row => this.filters.every(([field, value]) => row[field] === value)) || null, error: null }); },
            then(resolve, reject) {
              let result = rows.filter(row => this.filters.every(([field, value]) => row[field] === value));
              if (this.orderBy) result = result.slice().sort((a, b) => this.ascending ? String(a[this.orderBy]).localeCompare(String(b[this.orderBy])) : String(b[this.orderBy]).localeCompare(String(a[this.orderBy])));
              return Promise.resolve({ data: result.slice(0, this.limitValue), error: null }).then(resolve, reject);
            }
          };
          return query;
        },
        async insert(row) {
          if (rows.some(existing => existing.user_id === row.user_id && existing.backup_type === row.backup_type && existing.period_key === row.period_key)) return { error: { message: 'duplicate daily key' } };
          rows.push({ ...row });
          return { error: null };
        },
        delete() {
          const query = {
            filters: [],
            eq(field, value) { this.filters.push([field, value]); return this; },
            then(resolve, reject) {
              for (let index = rows.length - 1; index >= 0; index -= 1) {
                if (this.filters.every(([field, value]) => rows[index][field] === value)) rows.splice(index, 1);
              }
              return Promise.resolve({ error: null }).then(resolve, reject);
            }
          };
          return query;
        }
      };
    }
  };
  return { client, objects, rows };
}

function loadModule() {
  const windowShim = {};
  return new Function('window', 'crypto', moduleSource + ';return window.MedStockCloudBackup;')(windowShim, webcrypto);
}

(async () => {
  const api = loadModule();
  const fixture = {
    settings: { userName: 'Test user' },
    products: [{ id: 'p1', name: 'Medicine' }],
    batches: [{ id: 'b1', productId: 'p1', batchNumber: 'B-1', currentQty: 4 }],
    movements: [], discarded: [], alerts: [], equipment: [], certificates: []
  };

  const history = fakeClient();
  const firstSaveAt = new Date(2027, 0, 4, 0, 5);
  const first = await api.backupNow({ client: history.client, userId: 'google-user-1', snapshot: fixture, now: firstSaveAt });
  assert.ok(first.backupId);
  assert.equal(history.rows.length, 1);
  assert.equal(history.rows[0].storage_backend, 'supabase');

  const objectCountAfterFirst = history.objects.size;
  const blockedAt = new Date(firstSaveAt.getTime() + 23 * 60 * 60 * 1000 + 59 * 60 * 1000);
  const blocked = await api.backupNow({ client: history.client, userId: 'google-user-1', snapshot: { ...fixture, settings: { userName: 'Changed' } }, now: new Date(firstSaveAt.getTime() + 23 * 60 * 60 * 1000 + 59 * 60 * 1000) });
  assert.equal(blocked.skipped, true);
  assert.equal(blocked.reason, 'cooldown');
  assert.equal(blocked.nextAllowedAt, new Date(firstSaveAt.getTime() + 24 * 60 * 60 * 1000).toISOString());
  assert.equal(history.rows.length, 1, 'A second save before 24 hours must not create another recovery point.');
  assert.equal(history.objects.size, objectCountAfterFirst, 'A blocked click must not upload, replace or delete an object.');

  const exactBoundary = new Date(firstSaveAt.getTime() + 24 * 60 * 60 * 1000);
  const second = await api.backupNow({ client: history.client, userId: 'google-user-1', snapshot: fixture, now: exactBoundary });
  assert.ok(second.backupId, 'A new manual save is allowed at the exact 24-hour boundary.');
  assert.equal(history.rows.length, 2);

  const restored = await api.restoreLatest({ client: history.client, userId: 'google-user-1' });
  assert.deepEqual(restored.data, fixture);
  const newest = history.rows.slice().sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const savedObject = history.objects.get(newest.storage_path);
  history.objects.set(newest.storage_path, savedObject.replace('"AES-256-GCM"', '"AES-256-GCMx"'));
  const fallback = await api.restoreLatest({ client: history.client, userId: 'google-user-1' });
  assert.deepEqual(fallback.data, fixture, 'A corrupted newest backup must fall back to an older verified copy.');
  assert.deepEqual(await api.restoreLatest({ client: history.client, userId: 'another-google-user' }), { found: false });

  // Simulate 28 subsequent successful 24-hour saves across fresh app instances.
  for (let offset = 2; offset <= 29; offset += 1) {
    const newInstall = loadModule();
    const saveAt = new Date(firstSaveAt.getTime() + offset * 24 * 60 * 60 * 1000);
    await newInstall.backupNow({ client: history.client, userId: 'google-user-1', snapshot: fixture, now: saveAt });
  }
  assert.equal(history.rows.length, 30, 'The account retains exactly 30 successful recovery points.');
  const oldestBeforePrune = history.rows.slice().sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const thirtyFirstInstall = loadModule();
  const thirtyFirstSaveAt = new Date(firstSaveAt.getTime() + 30 * 24 * 60 * 60 * 1000);
  const thirtyFirst = await thirtyFirstInstall.backupNow({ client: history.client, userId: 'google-user-1', snapshot: fixture, now: thirtyFirstSaveAt });
  assert.ok(thirtyFirst.backupId);
  assert.equal(history.rows.length, 30, 'The 31st verified save prunes the oldest recovery point.');
  assert.ok(!history.rows.some(row => row.backup_id === oldestBeforePrune.backup_id));
  assert.ok(!history.objects.has(oldestBeforePrune.storage_path), 'The oldest file is deleted only after a new verified save.');
  assert.equal((await thirtyFirstInstall.restoreLatest({ client: history.client, userId: 'google-user-1' })).found, true);

  const gap = fakeClient();
  await api.backupNow({ client: gap.client, userId: 'google-user-1', snapshot: fixture, now: new Date(2027, 0, 1, 10) });
  await api.backupNow({ client: gap.client, userId: 'google-user-1', snapshot: fixture, now: new Date(2027, 0, 16, 10) });
  assert.equal(gap.rows.length, 2, 'A long gap does not delete the previous recovery point.');

  const appSize = app.match(/const CLOUD_SNAPSHOT_MAX_BYTES=(\d+)\*1024\*1024/);
  assert.ok(appSize, 'The app-side cloud backup size preflight must be present.');
  assert.equal(Number(appSize[1]), 50, 'The app-side preflight must allow 50 MiB.');
  assert.equal(api.MAX_BYTES, 50 * 1024 * 1024, 'The encrypted backup engine must use the same 50 MiB limit.');
  assert.equal(api.RETAIN_BACKUPS, 30);
  assert.equal(api.DAILY_INTERVAL_MS, 24 * 60 * 60 * 1000);

  assert.ok(app.includes('data-action="save-my-data-to-cloud"'));
  assert.ok(app.includes('saveMyDataToCloud') && app.includes('window.MedStockCloudBackup.backupNow'));
  assert.ok(app.includes("title:'Save My Data to Cloud'"));
  assert.ok(app.includes('The next save is available 24 hours after a successful save.') && app.includes('That is the waiting period between saves, not the time an upload takes.'), 'The warning must distinguish the 24-hour cooldown from upload duration.');
  assert.ok(app.includes("if(a==='save-my-data-to-cloud')await saveMyDataToCloud();"), 'The Save My Data to Cloud button must have a live click action.');
  assert.ok(!app.includes('queueCloudBackup(') && !app.includes('ensureDailyCloudBackup(') && !app.includes('cacheCloudBackupRunnerSession(') && !app.includes('queueCloudBackupLatest(') && !app.includes('flushCloudBackupLatest(') && !app.includes('saveLatestSnapshot('), 'Cloud uploads must happen only after a manual button click.');
  assert.ok(app.includes('Your encrypted cloud copy starts as soon as you tap Save My Data to Cloud and is confirmed after upload verification.'), 'The warning must explain that the upload starts immediately and is verified before confirmation.');
  assert.ok(!moduleSource.includes('function schedule(') && !moduleSource.includes('setInterval('), 'The cloud backup module must not contain automatic scheduling.');
  assert.ok(moduleSource.includes("client.functions.invoke('medstock-r2-storage-url'") && moduleSource.includes('storage_backend:storageBackend'));
  assert.ok(keyFunction.includes('auth.getUser()') && keyFunction.includes('provider !== "google"') && keyFunction.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(migrationFiles.some(name => name.includes('medstock_cloud_backup_retention_and_size')));
  assert.ok(!moduleSource.includes('service_role') && !moduleSource.includes('SUPABASE_SERVICE_ROLE_KEY'));

  console.log('PASS  AES-256-GCM compressed backup round-trip and verified restore');
  console.log('PASS  Manual save cooldown blocks repeated clicks and permits the next save after 24 hours');
  console.log('PASS  30 successful recovery points are retained; oldest pruned only after verified save 31');
  console.log('PASS  Corrupt newest backup falls back to an older valid version');
  console.log('PASS  Per-Google-account isolation and server-managed encryption key recovery');
  console.log('PASS  50 MiB size alignment and manual-only save integration');
})().catch(error => { console.error(error); process.exitCode = 1; });
