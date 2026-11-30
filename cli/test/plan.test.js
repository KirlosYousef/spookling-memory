import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planOf } from '../src/wizard.js';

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
