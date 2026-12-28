// 匯入不中斷：沒抓完的詳情記在這台裝置上，頁面被關掉或重新載入後接著抓。
// 只記接續需要的欄位；姓名、身分證號不存，床號病歷號等由病患資料補回。
import type { DetailTarget } from './detailSync';

export interface SavedTarget {
  patientId: string;
  vsn: string;
  division: string;
  baseline: DetailTarget['baseline'];
}

export interface SavedJob<R> {
  uid: string;
  at: number;
  result: R;          // 匯入結果（摘要與撤銷依據），接續後卡片照樣能撤銷
  targets: SavedTarget[];
}

const KEY = 'ent_import_job';
const LOCK = 'ent-import-detail';
/** 隔太久就不接續：名單多半已經換過，重新匯入比較準 */
const MAX_AGE_MS = 12 * 60 * 60_000;

export function saveJob<R>(uid: string, result: R, targets: DetailTarget[]): void {
  const job: SavedJob<R> = {
    uid, at: Date.now(), result,
    targets: targets.map(({ patientId, hp, baseline }) => ({ patientId, vsn: hp.vsn, division: hp.division, baseline })),
  };
  try { localStorage.setItem(KEY, JSON.stringify(job)); } catch { /* 存不下就只是不能接續，不影響這次匯入 */ }
}

export function loadJob<R>(uid: string): SavedJob<R> | null {
  try {
    const job = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedJob<R> | null;
    if (!job) return null;
    if (job.uid === uid && Date.now() - job.at < MAX_AGE_MS && Array.isArray(job.targets)) return job;
  } catch { /* 壞掉的紀錄當作沒有 */ }
  clearJob();
  return null;
}

export function clearJob(): void {
  try { localStorage.removeItem(KEY); } catch { /* 同上 */ }
}

/** 抓好一位就劃掉一位；全部劃完就整筆清掉。 */
export function markDone(patientId: string): void {
  try {
    const job = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedJob<unknown> | null;
    if (!job) return;
    job.targets = job.targets.filter(t => t.patientId !== patientId);
    if (job.targets.length) localStorage.setItem(KEY, JSON.stringify(job));
    else clearJob();
  } catch { /* 同上 */ }
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/**
 * 切到別的 app 或斷線時，手機會中止進行中的連線。這種失敗不算數，回來後重做；
 * 一直開著卻失敗的（或 giveUp 判定不必重試的）照常丟出。
 */
export async function outlast<T>(
  run: () => Promise<T>,
  opts: { isCancelled: () => boolean; giveUp?: (err: unknown) => boolean },
): Promise<T> {
  for (;;) {
    let interrupted = document.hidden;
    const note = () => { if (document.hidden) interrupted = true; };
    document.addEventListener('visibilitychange', note);
    try {
      return await run();
    } catch (err) {
      if (opts.isCancelled() || opts.giveUp?.(err) || !(interrupted || !navigator.onLine)) throw err;
    } finally {
      document.removeEventListener('visibilitychange', note);
    }
    do { await sleep(1000); } while (!opts.isCancelled() && (document.hidden || !navigator.onLine));
  }
}

let running = 0;
/** 還在抓詳情時，自動更新要先等著 */
export const importRunning = () => running > 0;

/** 抓取期間不讓手機自動熄屏（熄屏後網頁會被暫停）。不支援的瀏覽器略過。 */
function keepScreenOn(): () => void {
  let released = false;
  let lock: WakeLockSentinel | undefined;
  const acquire = async () => {
    if (released || document.hidden) return;
    try {
      const got = await navigator.wakeLock?.request('screen');
      if (released) got?.release(); else lock = got;
    } catch { /* 省電模式會拒絕，照常抓 */ }
  };
  acquire();
  document.addEventListener('visibilitychange', acquire); // 切走時系統會收回，回來再要一次
  return () => {
    released = true;
    document.removeEventListener('visibilitychange', acquire);
    lock?.release().catch(() => {});
  };
}

/** onlyIfFree：另一個分頁正在抓就不重複（接續時用）。 */
export async function runExclusive(run: () => Promise<void>, onlyIfFree: boolean): Promise<void> {
  const work = async () => {
    running++;
    const letSleep = keepScreenOn();
    try { await run(); } finally { running--; letSleep(); }
  };
  if (!navigator.locks) return work();
  await navigator.locks.request(LOCK, { ifAvailable: true }, lock => (lock || !onlyIfFree ? work() : undefined));
}
