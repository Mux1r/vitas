// 執行：npx tsx src/importJob.check.ts
import assert from 'node:assert/strict';
import type { DetailTarget } from './detailSync';

const store = new Map<string, string>();
const doc = Object.assign(new EventTarget(), { hidden: false });
const nav = { onLine: true };
const define = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { value, configurable: true });
define('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
});
define('document', doc);
define('navigator', nav);
const { saveJob, loadJob, markDone, clearJob, outlast } = await import('./importJob');

const target = (id: string): DetailTarget => ({
  patientId: id,
  hp: { chartNumber: 'CHART-X', name: '測試甲', bedNumber: '1', vsn: '7', idNo: 'ID-X', division: '330' },
  baseline: { diagnosis: 'dx' },
});

// 記得住、抓完一位劃一位、全部抓完就清掉；姓名與證號不落地
saveJob('u1', { summary: 's' }, [target('a'), target('b')]);
assert.ok(!/測試甲|ID-X|CHART-X/.test([...store.values()].join()));
markDone('a');
assert.deepEqual(loadJob('u1')!.targets.map(t => t.patientId), ['b']);
markDone('b');
assert.equal(store.size, 0);

// 換人登入、放太久、內容壞掉：不接續並清掉
saveJob('u1', {}, [target('a')]);
assert.equal(loadJob('u2'), null);
assert.equal(store.size, 0);
saveJob('u1', {}, [target('a')]);
const now = Date.now;
Date.now = () => now() + 13 * 3600_000;
assert.equal(loadJob('u1'), null);
Date.now = now;
store.set('ent_import_job', '{壞掉');
assert.equal(loadJob('u1'), null);
clearJob();

const on = { isCancelled: () => false };
const hide = (v: boolean) => { doc.hidden = v; doc.dispatchEvent(new Event('visibilitychange')); };

// 一直開著的失敗照常丟出，不重試
let calls = 0;
await assert.rejects(outlast(async () => { calls++; throw new Error('x'); }, on));
assert.equal(calls, 1);

await Promise.all([
  // 中途切走而失敗：回來後重做
  (async () => {
    let n = 0;
    const p = outlast(async () => { if (++n === 1) { hide(true); throw new Error('斷線'); } return 'ok'; }, on);
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(n, 1); // 還沒回來，不重試
    hide(false);
    assert.equal(await p, 'ok');
    assert.equal(n, 2);
  })(),
]);

// PIN 錯誤這種重試也沒用的，切走過也直接丟出
await assert.rejects(outlast(async () => { hide(true); hide(false); throw new Error('PIN'); }, { ...on, giveUp: () => true }));

console.log('importJob ok');
