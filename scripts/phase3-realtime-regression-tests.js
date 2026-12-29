'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

assert.ok(html.includes("table:'organization_notifications'"), 'Realtime must subscribe to shared notification changes.');
assert.ok(html.includes("table:'organization_notification_actions'"), 'Realtime must subscribe to acknowledgement/action changes.');
assert.ok(html.includes("filter:'org_id=eq.'+orgId"), 'Realtime subscriptions must be restricted to the selected organisation.');
assert.ok(html.includes("client.channel('medstock-team-inbox-'+orgId)"), 'Each organisation must use its own Realtime channel.');
assert.ok(html.includes("if(page==='notifications')updateCloudTeamAlertsPanel()"), 'An open inbox must redraw after a Realtime event.');
assert.ok(html.includes('await stopCloudTeamRealtime();') && html.includes('await setupCloudTeamRealtime();'), 'Realtime channels must be cleaned up and rebound on account/workspace changes.');
assert.ok(packageJson.scripts['test:logic'].includes('phase3-realtime-regression-tests.js'), 'Phase 3 Realtime checks must run in the logic test suite.');

console.log('PASS  Phase 3 organisation-scoped Realtime inbox regression checks');
