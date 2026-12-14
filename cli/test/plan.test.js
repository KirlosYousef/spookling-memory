import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planOf, statusJson } from '../src/wizard.js';
import { writeCredentials } from '../src/credentials.js';
import { tmpHome } from './helpers.mjs';

const cloud = (entitlement) => ({ entitlement: async () => (entitlement instanceof Error ? Promise.reject(entitlement) : { entitlement }) });

test('plan: not logged in is unknown, and the API is not asked', async () => {
  let asked = false;
  const c = { entitlement: async () => { asked = true; return {}; } };
  assert.equal(await planOf({ token: null }, { cloud: c }), 'unknown');
  assert.equal(asked, false);
});

test('plan: a Memory plan, pro or power is its source; no access is none (subscription_required)', async () => {
  const login = { token: 'tok' };
  assert.equal(await planOf(login, { cloud: cloud({ access: true, source: 'memory_plan' }) }), 'memory_plan');
  assert.equal(await planOf(login, { cloud: cloud({ access: true, source: 'pro' }) }), 'pro');
  assert.equal(await planOf(login, { cloud: cloud({ access: false, source: null }) }), 'none');
});

test('plan: an API that cannot say (down, 401) is unknown, not none', async () => {
  assert.equal(await planOf({ token: 'tok' }, { cloud: cloud(new Error('offline')) }), 'unknown');
});

test('plan: none for a login without access, as the machine-readable value', async () => {
  assert.equal(await planOf({ token: 'tok' }, { cloud: cloud({ access: false, source: null }) }), 'none');
});

// ---- what the desktop app may offer without asking for anything

test('status --json says whether the Codex subscription can tag, and never blocks on a slow codex', async () => {
  const home = tmpHome();
  const asked = [];
  const codex = (env, opts) => { asked.push(opts); return { ok: true, line: 'Logged in' }; };
  let data = await statusJson({ project: home, home, get: async () => null, codex, probeTaggers: true });
  assert.equal(data.taggers.codex, true);
  assert.deepEqual(asked, [{ timeoutMs: 5000 }], 'the probe is short: status has to answer quickly');

  data = await statusJson({ project: home, home, get: async () => null, probeTaggers: true, codex: () => ({ ok: false, line: 'Not logged in' }) });
  assert.equal(data.taggers.codex, false, 'a codex that is not logged in is not offered');

  // no codex on the machine at all: spawnSync gives a non-zero status, which is the same "not offered"
  data = await statusJson({ project: home, home, get: async () => null, probeTaggers: true, codex: () => ({ ok: false, line: 'command not found: codex' }) });
  assert.equal(data.taggers.codex, false);

  // without --taggers nothing is spawned: app launch routing asks status on every start and must not wait for codex
  let spawned = false;
  data = await statusJson({ project: home, home, get: async () => null, codex: () => { spawned = true; return { ok: true }; } });
  assert.equal(spawned, false);
  assert.equal('taggers' in data, false);
});

test("status --json: a login without access says so neutrally, and keeps the machine value 'none'", async () => {
  const home = tmpHome();
  writeCredentials({ token: 'tok', apiUrl: 'https://api.example.test' }, { home });
  const common = { project: home, home, get: async () => null };
  const noAccess = await statusJson({ ...common, cloud: cloud({ access: false, source: null }) });
  assert.equal(noAccess.plan, 'none');
  assert.equal(noAccess.planMessage, "Cloud memory isn't enabled for this account.");
  assert.doesNotMatch(noAccess.planMessage, /subscri|plan page|trial|buy|purchase/i);
});
