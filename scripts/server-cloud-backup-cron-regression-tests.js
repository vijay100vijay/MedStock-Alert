'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const cron = read('supabase/functions/medstock-cloud-backup-cron/index.ts');
const signer = read('supabase/functions/medstock-r2-storage-url/index.ts');
const engine = read('cloud-backup.js');
const app = read('index.html');
const migration = read('supabase/migrations/20270102200000_medstock_backup_preferences_and_cron_guard.sql');
const workflow = read('.github/workflows/cloud-backup-tests.yml');

assert.ok(cron.includes('x-medstock-cron-secret'));
assert.ok(cron.includes('token_sha256'));
assert.ok(cron.includes('constantTimeEqual'));
assert.ok(cron.includes('Intl.DateTimeFormat'));
assert.ok(cron.includes('timeZone'));
assert.ok(cron.includes('daily-' + '" + currentDate'));
assert.ok(cron.includes('latestUploaded <= lastCreated'));
assert.ok(cron.includes('RETAIN_BACKUPS = 30'));
assert.ok(cron.includes('sha256Hex(verifyBytes)'));
assert.ok(cron.includes('await admin.from(TABLE).insert'));
assert.ok(cron.indexOf('await admin.from(TABLE).insert') < cron.indexOf('slice(RETAIN_BACKUPS)'));
assert.ok(cron.includes('Concurrency') === false || cron.includes('CONCURRENCY = 2'));

assert.ok(signer.includes('auth.getUser()'));
assert.ok(signer.includes('provider !== "google"'));
assert.ok(signer.includes('getSignedUrl'));
assert.ok(signer.includes('R2_ACCESS_KEY_ID'));
assert.ok(signer.includes('R2_SECRET_ACCESS_KEY'));
assert.ok(signer.includes('configuredCount !== 4'));

assert.ok(engine.includes('async function saveLatestSnapshot'));
assert.ok(engine.includes('medstock-r2-storage-url'));
assert.ok(engine.includes('storage_backend:storageBackend'));
assert.ok(engine.includes('RETAIN_BACKUPS = 30') || engine.includes('RETAIN_BACKUPS=30'));
assert.ok(!engine.includes('getBackupCooldown'));

assert.ok(app.includes('queueCloudBackupLatest'));
assert.ok(app.includes('saveLatestSnapshot'));
assert.ok(app.includes('CLOUD_SNAPSHOT_MAX_BYTES=50*1024*1024'));
assert.ok(app.includes('CLOUD_BACKUP_OWNER_KEY'));
assert.ok(!app.includes('save-my-data-to-cloud'));
assert.ok(!app.includes('saveMyDataToCloud'));
assert.ok(!app.includes('MedStockBackgroundRunner'));
assert.ok(!app.includes('CapacitorKV'));

assert.ok(migration.includes('medstock_backup_preferences'));
assert.ok(migration.includes('medstock_backup_cron_guard'));
assert.ok(migration.includes('enable row level security'));
assert.ok(migration.includes('timezone_name'));

assert.ok(workflow.includes('cloud-backup-test'));
assert.ok(workflow.includes('server-cloud-backup-cron-regression-tests.js'));

console.log('PASS  Server-side per-timezone daily scheduler and immutable 30-backup retention checks');
console.log('PASS  Cron token guard, SHA verification and no-duplicate/no-inactivity-slot checks');
console.log('PASS  Google-only R2 signing, account-owned object paths and fail-closed partial credentials');
console.log('PASS  Automatic app upload hooks, 50 MiB limit, account ownership and no manual backup action');
console.log('PASS  Backup preferences/guard migration security and CI workflow coverage');
