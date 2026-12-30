import { Examination, Gender, LabTest, Medication, Patient } from '../types';

export interface HisConfig {
  baseUrl: string;
  division: string;
  doctorCode: string;
  autoSync: boolean;
  dailyAutoSync: boolean;
}

export interface HisDivision {
  code: string;
  shortName: string;
  fullName: string;
}

export interface HisDoctor {
  code: string;
  name: string;
}

export interface HisInpatient {
  chartNumber: string;
  vsn: string;
  idNo: string;
  name: string;
  bedNumber: string;
  ward: string;
  gender: Gender;
  age: number;
  admissionDate: string;
  doctorCode: string;
  doctorName: string;
  secondaryDoctorCodes?: string[];
  secondaryDoctorNames?: string[];
  isSecondary?: boolean;
  division: string;
  fallbackDiagnosis: string;
  problems?: string[];
}

export interface HisDrainEntry {
  time: string;
  ml: number;
}

export interface HisDrainDay {
  date: string;
  totalMl: number;
  entries?: HisDrainEntry[];
}

export interface HisNursingDay {
  vitalTime?: string;
  bt?: string;
  btMax?: string;
  hr?: string;
  rr?: string;
  sbp?: string;
  dbp?: string;
  spo2?: string;
  o2Device?: string;
  pain?: string;
  stool?: string;
  drainTotalMl?: number;
  drainEntries?: HisDrainEntry[];
  urineMl?: number;
  intakeMl?: number;
}

export interface HisNursingData {
  vitalTime?: string;
  bt?: string;
  btMax24h?: string;
  hr?: string;
  rr?: string;
  sbp?: string;
  dbp?: string;
  spo2?: string;
  o2Device?: string;
  pain?: string;
  stool?: string;
  drains?: HisDrainDay[];
  urineDate?: string;
  urineMl?: number;
  intakeDate?: string;
  intakeMl?: number;
  byDate?: Record<string, HisNursingDay>;
  fetchedAt?: string;
}

export interface HisAllergyItem {
  name?: string;
  drug?: string;
  type?: string;
  date?: string;
}

export function getAllergyName(item: HisAllergyItem): string {
  return (item.name || item.drug || '').trim();
}

export function normalizeHisAllergies(raw: unknown): HisAllergyItem[] {
  if (!Array.isArray(raw)) return [];
  const out: HisAllergyItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    const label = String(rec.name ?? rec.drug ?? '').trim();
    if (!label) continue;
    const item: HisAllergyItem = { name: label, drug: label };
    const type = typeof rec.type === 'string' ? rec.type.trim() : '';
    const date = typeof rec.date === 'string' ? rec.date.trim() : '';
    if (type) item.type = type;
    if (date) item.date = date;
    out.push(item);
  }
  return out;
}

export function formatRenalDosing(val?: string | Record<string, string>): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object') {
    return Object.entries(val)
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
      .map(([k, v]) => `${k}: ${String(v).trim()}`)
      .join(' · ');
  }
  return '';
}

export function formatControlledLevel(val?: number | string): string {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  if (!s || s === '0') return '';
  return s;
}

export interface HisDrugDetail {
  code: string;
  status?: string;
  brandName?: string;
  chineseName?: string;
  genericName?: string;
  content?: string;
  doseUnit?: string;
  atcCode?: string;
  indication?: string;
  dosage?: string;
  acPc?: string;
  dietaryAdvice?: string[];
  pregnancy?: string;
  highAlert?: boolean;
  controlled?: number | string;
  maxDailyDose?: string;
  tdmRequired?: boolean;
  renalDosing?: string | Record<string, string>;
  subCode?: string;
  appearance?: string;
}

export interface HisPatientDetail {
  chartNumber: string;
  diagnosis: string;
  problems: string[];
  opDate?: string;
  opProcedure?: string;
  medications: Medication[];
  labTests: LabTest[];
  examinations: Examination[];
  nursing?: HisNursingData;
  allergies?: HisAllergyItem[];
  elapsedMs?: number;
}

const STORAGE_KEY = 'ent_his_config';
const MIGRATED_CLUSTER_KEY = 'ent_his_migrated_cluster_v1';
const PIN_KEY = 'ent_his_pin';
const NO_PIN_KEY = 'ent_his_no_pin'; // 按過「略過」，或開著 Tailscale 不用 PIN：不再主動問

/** 沒開 Tailscale 時要 PIN。勾了「記住」存 localStorage，沒勾只留到關掉這個分頁 */
export const loadHisPin = () => sessionStorage.getItem(PIN_KEY) ?? localStorage.getItem(PIN_KEY) ?? '';
export const isHisPinKept = () => !!localStorage.getItem(PIN_KEY);
export const skipHisPin = () => localStorage.setItem(NO_PIN_KEY, '1');
export function needsHisPin(): boolean {
  loadHisConfig(); // 舊版存的 PIN 先搬過來
  return !loadHisPin() && !localStorage.getItem(NO_PIN_KEY);
}
/** 登出時清掉，不留給共用電腦的下一個人 */
export function clearHisPin(): void {
  cachedActiveNode = null;
  sessionStorage.removeItem(PIN_KEY);
  [PIN_KEY, NO_PIN_KEY].forEach(k => localStorage.removeItem(k));
}

export const HIS_CLUSTER_URL = 'https://mux1r.github.io/his-bridge';
// 測試版用的模擬 Bridge，由啟動測試伺服器的環境變數指定；設了就只連它，正式 build 沒有
const MOCK_BRIDGE: string = (import.meta.env?.DEV && import.meta.env.VITE_HIS_MOCK) || '';
export const HIS_CLUSTER_NODES = MOCK_BRIDGE ? [MOCK_BRIDGE] : [
  'https://wpb005.tail54a813.ts.net',
  'https://wpb128.tail54a813.ts.net',
  'https://wpb265.tail54a813.ts.net',
  'https://wpi018.tail54a813.ts.net',
];
const LOCAL_BRIDGE_NODE = MOCK_BRIDGE || 'http://127.0.0.1:8080';
const SINGLE_NODE_URLS = new Set(HIS_CLUSTER_NODES.map(u => u.toLowerCase()));

export const DEFAULT_HIS_CONFIG: HisConfig = {
  baseUrl: HIS_CLUSTER_URL,
  division: '330',
  doctorCode: '',
  autoSync: false,
  dailyAutoSync: true,
};

export function isClusterBaseUrl(url: string): boolean {
  const clean = (url || '').trim().replace(/\/+$/, '').toLowerCase();
  return !clean || clean === 'auto' || clean === HIS_CLUSTER_URL.toLowerCase();
}

let cachedActiveNode: { url: string; at: number } | null = null;
const ACTIVE_NODE_TTL_MS = 3 * 60 * 1000;

// 節點有回應但不接受目前的 PIN（401）或已暫時鎖定（429）
export class HisPinError extends Error {}

function pinErrorFor(status: number, pin: string, serverMsg?: string): HisPinError {
  if (status === 429) return new HisPinError(serverMsg || 'PIN 碼錯誤次數過多，請稍後再試');
  return new HisPinError(pin ? 'PIN 碼不正確' : '沒有開 Tailscale 時要填 PIN 碼');
}

const pinHeaders = (pin: string): Record<string, string> => (pin ? { 'X-OR-PIN': pin } : {});

function firstResolved<T>(promises: Promise<T>[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (promises.length === 0) {
      reject(new Error('沒有可用的院內節點'));
      return;
    }
    let pending = promises.length;
    let settled = false;
    let lastErr: unknown = null;
    for (const p of promises) {
      p.then(
        val => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        },
        err => {
          // 全部失敗時優先回報 PIN 問題，而不是其他節點的連線失敗
          if (!(lastErr instanceof HisPinError)) lastErr = err;
          pending -= 1;
          if (!settled && pending === 0) {
            reject(lastErr || new Error('全部院內節點皆無法連線'));
          }
        }
      );
    }
  });
}

function shuffledNodes(exclude?: string): string[] {
  const list = HIS_CLUSTER_NODES.filter(u => u !== exclude);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (LOCAL_BRIDGE_NODE !== exclude) list.unshift(LOCAL_BRIDGE_NODE);
  return list;
}

async function probeNode(url: string, timeoutMs = 2500, pin = loadHisPin()): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/api/auth`, { signal: controller.signal, headers: pinHeaders(pin) });
    if (res.ok) return url;
    if (res.status === 401 || res.status === 429) {
      const data = await res.json().catch(() => null);
      throw pinErrorFor(res.status, pin, data?.error);
    }
    throw new Error(`HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveHisClusterNode(exclude?: string): Promise<string> {
  const now = Date.now();
  if (!exclude && cachedActiveNode && now - cachedActiveNode.at < ACTIVE_NODE_TTL_MS) {
    return cachedActiveNode.url;
  }
  const candidates = shuffledNodes(exclude);
  const winner = await firstResolved(candidates.map(u => probeNode(u, 2500)));
  cachedActiveNode = { url: winner, at: Date.now() };
  return winner;
}

/** 用這組 PIN 連一次，成功才記下來。keep = false 只留到關掉分頁 */
export async function verifyHisPin(pin: string, keep: boolean): Promise<void> {
  const { baseUrl } = loadHisConfig();
  const nodes = isClusterBaseUrl(baseUrl) ? shuffledNodes() : [baseUrl];
  await firstResolved(nodes.map(u => probeNode(u, 8000, pin)));
  clearHisPin();
  if (pin) (keep ? localStorage : sessionStorage).setItem(PIN_KEY, pin);
  else skipHisPin();
}

export function loadHisConfig(): HisConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_HIS_CONFIG };
    const parsed = JSON.parse(raw);
    // 舊版把 PIN 和設定存在一起：搬出來，照舊記住
    if (typeof parsed.pin === 'string') {
      if (parsed.pin.trim()) localStorage.setItem(PIN_KEY, parsed.pin.trim());
      delete parsed.pin;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    let baseUrl = typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
      ? parsed.baseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_HIS_CONFIG.baseUrl;
    if (!localStorage.getItem(MIGRATED_CLUSTER_KEY)) {
      if (SINGLE_NODE_URLS.has(baseUrl.toLowerCase())) {
        baseUrl = HIS_CLUSTER_URL;
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, baseUrl }));
      }
      localStorage.setItem(MIGRATED_CLUSTER_KEY, '1');
    }
    return {
      baseUrl,
      division: typeof parsed.division === 'string' && parsed.division.trim() ? parsed.division.trim() : DEFAULT_HIS_CONFIG.division,
      doctorCode: typeof parsed.doctorCode === 'string' ? parsed.doctorCode.trim() : '',
      autoSync: Boolean(parsed.autoSync),
      dailyAutoSync: parsed.dailyAutoSync === undefined ? true : Boolean(parsed.dailyAutoSync),
    };
  } catch {
    return { ...DEFAULT_HIS_CONFIG };
  }
}

export function saveHisConfig(cfg: HisConfig): void {
  try {
    cachedActiveNode = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...cfg,
      baseUrl: cfg.baseUrl.trim().replace(/\/+$/, '') || HIS_CLUSTER_URL,
    }));
  } catch {
    // ignore storage errors
  }
}

async function singleHisFetch<T>(nodeUrl: string, path: string, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const pin = loadHisPin();
  try {
    const res = await fetch(`${nodeUrl}${path}`, { signal: controller.signal, headers: pinHeaders(pin) });
    const data = await res.json();
    if (res.status === 401 || res.status === 429) throw pinErrorFor(res.status, pin, data?.error);
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') throw new Error('連線逾時，請確認 Tailscale 已開啟且院內電腦伺服器運行中');
    if (err instanceof TypeError) throw new Error('無法連線至院內伺服器（請確認 Tailscale 已開啟並已啟用 HTTPS Serve）');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function hisFetch<T>(baseUrl: string, path: string, timeoutMs = 15000): Promise<T> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!isClusterBaseUrl(cleanBase)) {
    return singleHisFetch<T>(cleanBase, path, timeoutMs);
  }
  let node: string;
  try {
    node = await resolveHisClusterNode();
  } catch (err) {
    if (err instanceof HisPinError) throw err;
    throw new Error('無法連線至任一院內節點（wpb005 / wpb128 / wpb265 / wpi018），請確認 Tailscale 已開啟');
  }
  try {
    return await singleHisFetch<T>(node, path, timeoutMs);
  } catch {
    cachedActiveNode = null;
    const fallbackNode = await resolveHisClusterNode(node);
    return singleHisFetch<T>(fallbackNode, path, timeoutMs);
  }
}

export async function fetchHisMeta(baseUrl: string): Promise<{ divisions: HisDivision[]; doctors: HisDoctor[] }> {
  return hisFetch(baseUrl, '/api/meta', 10000);
}

export async function fetchHisDivDoctors(baseUrl: string, division: string): Promise<HisDoctor[]> {
  const data = await hisFetch<{ doctors: HisDoctor[] }>(baseUrl, `/api/div-doctors?div=${encodeURIComponent(division)}`, 10000);
  return data.doctors || [];
}

export async function fetchHisPatients(baseUrl: string, division: string, doctorCode = ''): Promise<HisInpatient[]> {
  const qs = new URLSearchParams({ div: division });
  if (doctorCode.trim()) qs.set('dr', doctorCode.trim());
  const data = await hisFetch<{ patients: HisInpatient[] }>(baseUrl, `/api/mo/patients?${qs.toString()}`, 15000);
  return data.patients || [];
}

export async function fetchHisPatientDetail(
  baseUrl: string,
  chartNumber: string,
  opts?: { vsn?: string; idNo?: string; division?: string }
): Promise<HisPatientDetail> {
  const qs = new URLSearchParams({ chart: chartNumber });
  if (opts?.vsn) qs.set('vsn', opts.vsn);
  if (opts?.idNo) qs.set('id_no', opts.idNo);
  if (opts?.division) qs.set('div', opts.division);
  const data = await hisFetch<HisPatientDetail>(baseUrl, `/api/mo/patient-detail?${qs.toString()}`, 25000);
  if (Array.isArray(data.allergies)) {
    data.allergies = normalizeHisAllergies(data.allergies);
  }
  return data;
}

export async function fetchHisNursingVitals(
  baseUrl: string,
  chartNumber: string,
  division = '330'
): Promise<HisNursingData> {
  const qs = new URLSearchParams({ chart: chartNumber, div: division });
  const data = await hisFetch<{ nursing?: HisNursingData }>(baseUrl, `/api/np/vitals?${qs.toString()}`, 15000);
  return data.nursing || {};
}

const drugDetailCache = new Map<string, HisDrugDetail>();

export async function fetchHisDrugDetail(
  baseUrl: string,
  code: string
): Promise<HisDrugDetail> {
  const clean = (code || '').trim().toUpperCase();
  if (!clean) throw new Error('無藥品代碼');
  const cached = drugDetailCache.get(clean);
  if (cached) return cached;
  const qs = new URLSearchParams({ code: clean });
  const data = await hisFetch<HisDrugDetail & { ok?: boolean; drug?: HisDrugDetail }>(
    baseUrl,
    `/api/mo/drug?${qs.toString()}`,
    12000
  );
  const detail: HisDrugDetail = data.drug ? data.drug : data;
  drugDetailCache.set(clean, detail);
  return detail;
}

export async function fetchHisAllergies(
  baseUrl: string,
  chartNumber: string
): Promise<HisAllergyItem[]> {
  const clean = (chartNumber || '').trim();
  if (!clean) return [];
  const qs = new URLSearchParams({ chart: clean });
  const data = await hisFetch<{ allergies?: unknown }>(
    baseUrl,
    `/api/mo/allergies?${qs.toString()}`,
    12000
  );
  return normalizeHisAllergies(data.allergies);
}

export interface HisPatientLookupResult {
  ok: boolean;
  found: boolean;
  patient: {
    chartNumber: string;
    name: string;
    idNo?: string;
    gender?: string;
    age?: number;
  } | null;
}

export async function lookupHisPatientByIdNo(
  baseUrl: string,
  idNo: string
): Promise<HisPatientLookupResult> {
  const qs = new URLSearchParams({ id_no: idNo.trim().toUpperCase() });
  return hisFetch<HisPatientLookupResult>(baseUrl, `/api/patient/lookup?${qs.toString()}`, 10000);
}

export interface PacsImageItem {
  index: number;
  sopInstanceUid: string;
  imageUrl: string;
}

export interface PacsSeries {
  id: string;
  label: string;
  count: number;
  images: PacsImageItem[];
}

export interface PacsListResponse {
  ok: boolean;
  chart: string;
  an: string;
  count: number;
  series?: PacsSeries[];
  images: PacsImageItem[];
  nodeUrl: string;
}

export type HisMediaCategory = 'ward' | 'or' | 'er' | 'opd';

export interface HisMediaItem {
  recNo: number;
  vsn?: string;
  category: HisMediaCategory;
  categoryLabel: string;
  typ1?: string;
  typ2?: string;
  takenAt: string;
  date: string;
  uno: string;
  seqNo?: number;
  thumbUrl: string;
  imageUrl: string;
}

export interface HisMediaListResponse {
  ok: boolean;
  chart: string;
  count: number;
  items: HisMediaItem[];
  nodeUrl: string;
}

export type ViewerSwitchTarget =
  | { id: string; kind: 'pacs'; an: string; title: string; subtitle?: string }
  | { id: string; kind: 'photo'; title: string; subtitle?: string; items: HisMediaItem[]; initialIndex?: number; nodeUrl?: string };

export const MEDIA_CATEGORY_GROUPS: { key: HisMediaCategory; label: string }[] = [
  { key: 'or', label: '手術室' },
  { key: 'ward', label: '病房' },
  { key: 'opd', label: '門診' },
  { key: 'er', label: '急診' },
];

export function buildViewerSwitchTargets(
  examinations: Examination[] = [],
  media: HisMediaItem[] = [],
  mediaNodeUrl = ''
): ViewerSwitchTarget[] {
  const targets: ViewerSwitchTarget[] = [];
  const seenAn = new Set<string>();
  const sortedExams = [...examinations].sort((a, b) => (b.orderedDate || '').localeCompare(a.orderedDate || ''));
  for (const ex of sortedExams) {
    const an = (ex.id || '').trim().replace(/^his-exm-/i, '');
    if (!an || !ex.id?.startsWith('his-exm-') || seenAn.has(an)) continue;
    seenAn.add(an);
    const shortDate = ex.orderedDate && ex.orderedDate.length >= 10 ? ex.orderedDate.slice(5, 10).replace('-', '/') : (ex.orderedDate || '');
    targets.push({
      id: `pacs:${an}`,
      kind: 'pacs',
      an,
      title: [shortDate, ex.name].filter(Boolean).join(' '),
      subtitle: ex.orderedDate || '',
    });
  }
  if (media.length > 0) {
    const firstDate = media[0]?.date || '';
    targets.push({
      id: 'photo:all',
      kind: 'photo',
      title: `臨床照片（全部 ${media.length} 張）`,
      subtitle: firstDate,
      items: media,
      nodeUrl: mediaNodeUrl,
    });
    for (const grp of MEDIA_CATEGORY_GROUPS) {
      const sub = media.filter(m => m.category === grp.key);
      if (sub.length > 0) {
        targets.push({
          id: `photo:${grp.key}`,
          kind: 'photo',
          title: `臨床照片（${grp.label} ${sub.length} 張）`,
          subtitle: sub[0]?.date || '',
          items: sub,
          nodeUrl: mediaNodeUrl,
        });
      }
    }
  }
  return targets;
}

/**
 * 查詢指定檢查單號的 PACS 影像清單，並回傳實際命中的節點網址，
 * 讓後續抓取單張影像時打到同一台已快取 WADO_URL 的節點。
 */
export async function fetchHisPacsList(
  baseUrl: string,
  chartNumber: string,
  an: string
): Promise<PacsListResponse> {
  const cleanAn = an.trim().replace(/^his-exm-/i, '');
  const qs = new URLSearchParams({ chart: chartNumber.trim(), an: cleanAn });
  const path = `/api/pacs/list?${qs.toString()}`;
  const isCluster = isClusterBaseUrl(baseUrl);
  let node = isCluster ? await resolveHisClusterNode() : baseUrl.trim().replace(/\/+$/, '');
  try {
    const res = await singleHisFetch<Omit<PacsListResponse, 'nodeUrl'>>(node, path, 15000);
    return { ...res, nodeUrl: node };
  } catch (err) {
    if (!isCluster) throw err;
    cachedActiveNode = null;
    node = await resolveHisClusterNode(node);
    const res = await singleHisFetch<Omit<PacsListResponse, 'nodeUrl'>>(node, path, 15000);
    return { ...res, nodeUrl: node };
  }
}

export async function fetchHisPacsImageBlobUrl(
  nodeUrl: string,
  imageUrl: string,
  rows = 1024
): Promise<string> {
  const base = nodeUrl.replace(/\/+$/, '');
  const sep = imageUrl.includes('?') ? '&' : '?';
  const fullUrl = `${base}${imageUrl}${sep}rows=${rows}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(fullUrl, {
      signal: controller.signal,
      headers: pinHeaders(loadHisPin()),
    });
    if (!res.ok) throw new Error(`影像載入失敗 (${res.status})`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 查詢病患院內 MO23 臨床照片／繪圖清單，並回傳命中的節點網址供縮圖與原圖沿用。
 */
export async function fetchHisPatientMedia(
  baseUrl: string,
  chartNumber: string
): Promise<HisMediaListResponse> {
  const clean = (chartNumber || '').trim();
  if (!clean) return { ok: true, chart: '', count: 0, items: [], nodeUrl: '' };
  const qs = new URLSearchParams({ chart: clean });
  const path = `/api/mo/media?${qs.toString()}`;
  const isCluster = isClusterBaseUrl(baseUrl);
  let node = isCluster ? await resolveHisClusterNode() : baseUrl.trim().replace(/\/+$/, '');
  try {
    const res = await singleHisFetch<Omit<HisMediaListResponse, 'nodeUrl'>>(node, path, 15000);
    return {
      ok: Boolean(res?.ok ?? true),
      chart: res?.chart || clean,
      count: Array.isArray(res?.items) ? res.items.length : 0,
      items: Array.isArray(res?.items) ? res.items : [],
      nodeUrl: node,
    };
  } catch (err) {
    if (!isCluster) throw err;
    cachedActiveNode = null;
    node = await resolveHisClusterNode(node);
    const res = await singleHisFetch<Omit<HisMediaListResponse, 'nodeUrl'>>(node, path, 15000);
    return {
      ok: Boolean(res?.ok ?? true),
      chart: res?.chart || clean,
      count: Array.isArray(res?.items) ? res.items.length : 0,
      items: Array.isArray(res?.items) ? res.items : [],
      nodeUrl: node,
    };
  }
}

export async function fetchHisMediaBlobUrl(
  nodeUrl: string,
  pathUrl: string
): Promise<string> {
  const base = (nodeUrl || '').replace(/\/+$/, '');
  const fullUrl = /^https?:\/\//i.test(pathUrl) ? pathUrl : `${base}${pathUrl}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(fullUrl, {
      signal: controller.signal,
      headers: pinHeaders(loadHisPin()),
    });
    if (!res.ok) throw new Error(`照片載入失敗 (${res.status})`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } finally {
    clearTimeout(timer);
  }
}

export interface GmrBriefingResponse {
  output: string;
  elapsedMs: number;
  dataLength: number;
}

/**
 * 透過院內橋接伺服器自動抓取病患 DCOM 資料（問題清單/用藥/檢驗/檢查）並直接呼叫院內 GMR AI 產生交班報告。
 */
export async function generateHisBriefing(
  baseUrl: string,
  payload: { chartNumber: string; division?: string; promptText: string; extraNotes?: string; userId?: string }
): Promise<GmrBriefingResponse> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const postTo = async (nodeUrl: string): Promise<GmrBriefingResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180000);
    try {
      const res = await fetch(`${nodeUrl}/api/gmr/briefing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...pinHeaders(loadHisPin()) },
        body: JSON.stringify({
          chart: payload.chartNumber,
          division: payload.division || '330',
          promptText: payload.promptText,
          extraNotes: payload.extraNotes || '',
          userId: payload.userId || '15300',
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      return data as GmrBriefingResponse;
    } catch (err: any) {
      if (err?.name === 'AbortError') throw new Error('GMR 生成逾時，請稍後再試');
      if (err instanceof TypeError) throw new Error('無法連線至院內伺服器（請確認 Tailscale 已開啟）');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  if (!isClusterBaseUrl(cleanBase)) {
    return postTo(cleanBase);
  }
  let node: string;
  try {
    node = await resolveHisClusterNode();
  } catch (err) {
    if (err instanceof HisPinError) throw err;
    throw new Error('無法連線至任一院內節點（wpb005 / wpb128 / wpb265 / wpi018），請確認 Tailscale 已開啟');
  }
  try {
    return await postTo(node);
  } catch (err: any) {
    if (String(err?.message || '').includes('GMR 生成逾時')) throw err;
    cachedActiveNode = null;
    const fallbackNode = await resolveHisClusterNode(node);
    return postTo(fallbackNode);
  }
}

export const LAB_STANDARD_CATEGORIES = ['CBC/DC', 'RFT', 'LFT', '電解質', '生化', '發炎', '凝血', '心肌', '感染', '尿液', '培養', '其他'] as const;

// 看項目名稱分類。和 his-bridge 的 MoClientCore.cs（BuildLabCategories）是同一份，改的時候兩邊一起改
const LAB_CATEGORY_BY_NAME = new Map(Object.entries({
  'RFT': ['BUN', 'Cr', 'eGFR', 'CCr'],
  'LFT': ['AST', 'ALT', 'ALP', 'GGT', 'T-Bil', 'D-Bil', 'Alb', 'Globulin', 'TP'],
  '電解質': ['Na', 'K', 'Cl', 'Ca', 'iCa', 'Mg', 'P'],
  '生化': ['Glu', 'Glu PC', 'HbA1c', 'T-Chol', 'TG', 'HDL', 'LDL', 'UA', 'LDH', 'Lactate', 'Ammonia', 'Amylase', 'Lipase'],
  '發炎': ['CRP', 'hs-CRP', 'PCT', 'ESR'],
  '凝血': ['PT', 'APTT', 'INR', 'Bleeding time', 'Clotting time', 'D-dimer', 'Fibrinogen'],
  '心肌': ['Trop I', 'Trop T', 'CK-MB', 'CPK', 'BNP', 'NT-proBNP'],
  '感染': ['HBsAg', 'Anti-HBs', 'Anti-HBc', 'Anti-HBc IgM', 'HBeAg', 'Anti-HBe', 'HBV DNA', 'Anti-HCV', 'HCV RNA', 'HIV', 'HIV viral load', 'RPR', 'TPPA'],
  '尿液': ['U/A', 'ALB/CRE(u)', 'TP/CRE(u)', 'Microalb(u)'],
}).flatMap(([cat, names]) => names.map(n => [n.toLowerCase(), cat] as const)));
const URINE_CHEMISTRY = ['Na', 'K', 'Cl', 'Ca', 'Mg', 'P', 'Cr', 'BUN', 'UA', 'Glu', 'Alb', 'Amylase', 'Protein'];

/** 去掉中文、造字與方法括號，保留英文縮寫；清完是空的，或只剩分不出是哪種病毒的 IgG／IgM，就用原名 */
function cleanLabName(s: string): string {
  let cleaned = s.replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\ue000-\uf8ff]+/g, ' ');
  cleaned = cleaned.replace(/\((?:EIA|LIA|CLIA|ECLIA|快速法|[^)]{0,12})\)/gi, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').replace(/^[\s\-/(),、]+|[\s\-/(),、]+$/g, '');
  return !cleaned || (s.includes('病毒') && /^Ig[GMA]$/i.test(cleaned)) ? s : cleaned;
}

/**
 * 將院內各種中英混雜／跨機台／跨檢驗碼的項目名稱正規化為簡潔英文縮寫，
 * 讓同項目（不同代碼或機台）可自動合併到同一欄比較趨勢；原始名稱可保留於 rawName。
 */
export function normalizeLabName(rawName: string): string {
  const s = (rawName || '').trim();
  if (!s) return '';
  const up = s.toUpperCase();

  if (up === 'URINALYSIS' || up === 'U/A') return 'U/A';
  // 名稱像、其實不同的項目要先挑出來，不然會被當成血液數值。例子都是院內實際的品項名稱
  // 整理過的名稱再丟進來要不變（his-bridge 已經整理過一次）
  if (/^(?:24h )?U-/i.test(s) || s.endsWith(' (尿)')) return s;
  if (s.includes('K他命')) return 'Ketamine';
  if (/MIXING|MIXED|^STONE|電泳|ISOENZYME|比較值/i.test(s)) return cleanLabName(s);
  if (/HIV.*負荷/i.test(s)) return 'HIV viral load';
  if (/GLU|血糖/i.test(s) && /餐後|飯後|(?<![A-Z])PC(?![A-Z])/i.test(s)) return 'Glu PC';
  const insulin = up.startsWith('INSULIN') && !up.includes('GROWTH');
  if (insulin || up.startsWith('C-PEPTIDE') || /OGTT|G\.T\.T/i.test(s) || s.includes('耐量') || s.includes('口服')) {
    const test = insulin ? 'Insulin' : up.startsWith('C-PEPTIDE') ? 'C-peptide' : 'OGTT';
    if (up.includes('GLUCAGON')) return `${test} (glucagon)`;
    const at = s.match(/([0-9]+)\s*(小時|hr|分|min)/i);
    if (at) return `${test} ${at[1]}${/分|min/i.test(at[2]) ? 'min' : 'hr'}`;
    return test + (/空腹|(?<![A-Z])AC(?![A-Z])/i.test(s) ? ' AC' : '');
  }
  const dial = s.match(/^(?:([0-9]+)小時)?透析液\s*(.+)$/);
  if (dial) return `${normalizeLabName(dial[2])} (透析液${dial[1] ? ` ${dial[1]}hr` : ''})`;
  const fluid = s.match(/^(.*?[^\s(（])\s*[(（][^()（）]*?(體液|胸水|腹水|透析液|腦脊髓液|CSF)(\s[0-9]+hr)?[^()（）]*[)）]/);
  if (fluid) return `${normalizeLabName(fluid[1])} (${fluid[2]}${fluid[3] || ''})`;
  if (up.startsWith('TP') && up.includes('/CRE')) return 'TP/CRE(u)';
  if (s.startsWith('尿液肌酸酐')) return 'U-Cr';
  if (s.startsWith('尿蛋白(')) return 'U-Protein';
  if (/HCV[- ]RNA(?! GENO)/i.test(s)) return 'HCV RNA';
  if ((up.includes('(U)') || up.includes('URINE') || /[(（][^()（）]*尿(?![素酸毒])/.test(s)) && !up.includes('/CRE') && !up.includes('MICROALB')) {
    const serum = normalizeLabName(s.replace(/\(\s*U\s*\)|[(（][^()（）]*(?:尿|URINE)[^()（）]*[)）]|URINE|RANDOM|24\s*H(?:RS?)?(?![A-Z])|[\u4e00-\u9fff、/]+/gi, ' '));
    if (URINE_CHEMISTRY.includes(serum)) return `${/24\s*H|24小時/i.test(s) ? '24h ' : ''}U-${serum}`;
    if (/[(（][^()（）]*URINE/i.test(s)) return `${cleanLabName(s.replace(/[(（][^()（）]*URINE.*$/i, ' '))} (尿)`;
  }
  const tumorCa = up.match(/^CA[\s-]*(?:(125)|(15|19|72)[\s-]*([3-9]))(?![0-9])/);
  if (tumorCa) return `CA ${tumorCa[1] ?? `${tumorCa[2]}-${tumorCa[3]}`}`;
  if (up.startsWith('TSH') && up.includes('RECEPT')) return 'TSH receptor Ab';
  if (up.includes('AFP') || up.includes('FETOPROTEIN')) return 'AFP';
  if (/EGFR/i.test(s) && /突變|基因|MUTATION/i.test(s)) return 'EGFR 基因檢測';
  if (up.includes('DIMER')) return 'D-dimer';
  if (up.startsWith('BNP')) return 'BNP';
  if (up.includes('HS-CRP') || up.includes('HSCRP') || s.includes('高敏感C反應')) return 'hs-CRP';
  if (up.includes('C.R.P') || up.includes('C-REACTIVE') || up === 'CRP' || up.startsWith('CRP ')) return 'CRP';
  if (up.includes('ALB(U)/CRE(U)') || up.includes('ALB/CRE')) return 'ALB/CRE(u)';
  if (up.includes('MICROALB') || s.includes('尿微蛋白')) return 'Microalb(u)';
  if (up.includes('URINE CREATININE') || s.includes('肌酐、尿')) return 'U-Cr';
  if (up.includes('APTT') || s.includes('部份凝血')) return 'APTT';
  if (up.includes('INR')) return 'INR';
  if (up.includes('PROTHROM') || up === 'PT' || up.startsWith('PT ') || (s.includes('凝血') && s.includes('原時間'))) return 'PT';
  if (up.includes('CKMB') || up.includes('CK-MB')) return 'CK-MB';
  if (up.includes('C.P.K') || up === 'CPK' || up === 'CK' || s.includes('肌酸磷化')) return 'CPK';
  if (up.includes('TROPONIN I') || up.includes('TROP I') || up === 'TNI') return 'Trop I';
  if (up.includes('TROPONIN T') || up.includes('TROP T') || up === 'TNT') return 'Trop T';
  if (up.includes('NT-PRO') || up.includes('PROBNP')) return 'NT-proBNP';
  if (up.includes('AMMONIA') || s.includes('血氨')) return 'Ammonia';
  if ((up.includes('FREE T4') && !up.includes('INDEX')) || up === 'FT4') return 'free T4';
  if (up.includes('FREE T3') || up === 'FT3') return 'free T3';
  if (up.startsWith('TSH')) return 'TSH';
  if (up.includes('E.S.R') || up === 'ESR') return 'ESR';
  if (up.includes('HBA1C') || s.includes('醣化血紅素')) return 'HbA1c';
  if (up.startsWith('PCT') || up.includes('(PCT)') || up.includes('PROCALCITONIN')) return 'PCT';
  if (/(?<![A-Z])(?:S-?)?GOT(?![A-Z])|(?<![A-Z])AST(?![A-Z])/.test(up)) return 'AST';
  if (/(?<![A-Z])(?:S-?)?GPT(?![A-Z])|(?<![A-Z])ALT(?![A-Z])/.test(up)) return 'ALT';
  if (up.includes('B.U.N') || up === 'BUN' || up.startsWith('BUN ') || up.startsWith('BUN(')) return 'BUN';
  if (up.startsWith('C.C.R') || up === 'CCR') return 'CCr';
  if (/^(?:TOTAL PROTEIN|T-PROTEIN|PROTEIN[-\s,]*TOTAL)/.test(up) || up === 'TP') return 'TP';
  if (up === 'PROTEIN') return 'Protein';
  if (up.startsWith('GLOBULIN')) return 'Globulin';
  if (up.startsWith('FIBRINOGEN') || up.startsWith('FIBR(')) return 'Fibrinogen';
  if (up.includes('EGFR')) return 'eGFR';
  if (up === 'CREA' || up === 'CR' || up.startsWith('CREA ') || up.startsWith('CREA(') || up.startsWith('CREATININ')) return 'Cr';
  if (up.includes('T-BIL') || /TOTAL BILIRUBIN|BILIRUBIN[-\s,]*TOTAL/.test(up) || up.includes('BIL-T') || up.includes('TBIL')) return 'T-Bil';
  if (up.includes('D-BIL') || /DIRECT BILIRUBIN|BILIRUBIN[-\s,]*DIRECT/.test(up) || up.includes('BIL-D') || up.includes('DBIL')) return 'D-Bil';
  if (up.startsWith('ALBUMIN') || up === 'ALB' || up.startsWith('ALB ')) return 'Alb';
  if (up.includes('GLUCOSE') || up === 'GLU' || up.startsWith('GLU ') || (s.includes('血糖') && !s.includes('刺激'))) return 'Glu';
  if (up === 'NA' || up.startsWith('NA ') || up.startsWith('NA(') || up.startsWith('SODIUM')) return 'Na';
  if (up === 'K' || up.startsWith('K ') || up.startsWith('K(') || up.startsWith('POTASSIUM')) return 'K';
  if (up === 'CL' || up.startsWith('CL ') || up.startsWith('CL(') || up.startsWith('CHLORIDE')) return 'Cl';
  if (up.includes('FREE CA') || up.includes('IONIZED CA') || up === 'ICA') return 'iCa';
  if (up === 'CA' || up.startsWith('CA ') || up.startsWith('CA(') || up.startsWith('CALCIUM')) return 'Ca';
  if (up === 'MG' || up.startsWith('MG ') || up.startsWith('MG(') || up.startsWith('MAGNESIUM')) return 'Mg';
  if (up === 'P' || up.startsWith('P ') || up.startsWith('P(') || up.startsWith('PHOSPHOR') || up.startsWith('INORGANIC P')) return 'P';
  if (up.includes('HDL')) return 'HDL';
  if (up.includes('LDL')) return 'LDL';
  if (up.includes('TRIGLYCERIDE') || up === 'TG') return 'TG';
  if (up.includes('CHOLESTEROL') || up === 'T-CHOL' || up === 'CHOL') return 'T-Chol';
  if (/(?<![A-Z])URIC ACID/.test(up) || up === 'UA') return 'UA';
  if (up.includes('ALK-P') || /(?<![A-Z-])ALP(?![A-Z])/.test(up) || up.includes('ALKALINE PHOS')) return 'ALP';
  if (up.includes('R-GT') || up.includes('GGT') || up.includes('GAMMA-GT')) return 'GGT';
  if (/^L\.?D\.?H(?!\s*(?:[0-9]|ISO))/.test(up)) return 'LDH';
  if (up.includes('LACTATE') || up.includes('LACTIC ACID') || /^乳酸(?!脫氫)/.test(s)) return 'Lactate';
  if (up.includes('AMYLASE')) return 'Amylase';
  if (up.includes('LIPASE')) return 'Lipase';
  if (up.includes('HBS AG') || up.includes('HBSAG')) return 'HBsAg';
  if (up.includes('ANTI-HBS')) return 'Anti-HBs';
  if (up.includes('ANTI-HBC IGM')) return 'Anti-HBc IgM';
  if (up.includes('ANTI-HBC')) return 'Anti-HBc';
  if (up.includes('HBEAG')) return 'HBeAg';
  if (up.includes('ANTI-HBE')) return 'Anti-HBe';
  if (up.includes('ANTI-HCV')) return 'Anti-HCV';
  if (s.includes('B型肝炎DNA') || up.includes('HBV DNA') || up.includes('HBV-DNA')) return 'HBV DNA';
  if (up.startsWith('SCC')) return 'SCC';
  if (up.startsWith('CEA')) return 'CEA';
  if (up.startsWith('IGE')) return 'IgE';
  if (up.includes('HIV')) return 'HIV';
  if (up.includes('TPPA')) return 'TPPA';
  if (up.includes('RPR')) return 'RPR';
  if (up.includes('CLO TEST')) return 'CLO test';
  if (s.includes('幽門') && !up.includes('CLO')) return 'H. pylori';
  if (up.includes('VARICELLA ZOSTER IGM') || up.includes('VZV IGM')) return 'VZV IgM';
  if (up.includes('VARICELLA ZOSTER IGG') || up.includes('VZV IGG')) return 'VZV IgG';
  if (up.includes('AMPHETAMINE')) return 'Amphetamine';
  if (up.includes('MORPHINE')) return 'Morphine';
  if (up.includes('BLEEDING TIME')) return 'Bleeding time';
  if (up.includes('CLOTTING TIME')) return 'Clotting time';
  if (up.includes('BLOOD TYPE')) return 'Blood type';

  return cleanLabName(s);
}

export function normalizeLabCategory(normName: string, rawCategory?: string): string {
  const known = LAB_CATEGORY_BY_NAME.get(normName.toLowerCase());
  if (known) return known;
  if (/^(?:24h )?U-/.test(normName) || rawCategory === '尿液常規') return '尿液';
  if (rawCategory && (LAB_STANDARD_CATEGORIES as readonly string[]).includes(rawCategory)) return rawCategory;
  return '其他';
}

/**
 * 「Sp.Gr.:1.015, pH:5.5, …」這種一整串的檢驗（U/A、Stool Routine…）拆成一項一筆給表格分欄。
 * 效價「RPR 1:32, TPPA 1:640」也拆。看不準的原樣回傳：不是每段都有項目名、同名項目、太長的文字報告。
 */
export function splitPanel(lab: LabTest): LabTest[] {
  const items = (lab.value || '').split(/[,，;；\n]\s*(?=[^,，;；:：\n]+[:：])/).map(p =>
    p.match(/^\s*([a-z][^:：]{0,29}?)\s+(1:\d+\S*)\s*$/i) || p.match(/^\s*([a-z\u4e00-\u9fff][^:：]{0,29}?)\s*[:：]\s*(.{0,40}?)\s*$/i));
  const ok = items.length > 1 && items.every(m => m && !/\s\d+$/.test(m[1])) && new Set(items.map(m => m![1])).size === items.length;
  return ok ? items.map(m => ({ ...lab, name: m![1], rawName: normalizeLabName(lab.name), value: m![2] })) : [lab];
}

export function splitDiagnosisProblems(diagnosis?: string, problems?: string[]): { primary: string; all: string[] } {
  const seen = new Set<string>();
  const all: string[] = [];
  const push = (s: string) => {
    // 單一問題過長換行不應被拆成多個問題，將內部換行壓成空白
    const t = s.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!t || seen.has(t)) return;
    seen.add(t);
    all.push(t);
  };
  if (Array.isArray(problems) && problems.length > 0) {
    for (const p of problems) {
      if (typeof p === 'string') push(p);
    }
  }
  if (all.length === 0 && diagnosis?.trim()) {
    for (const part of diagnosis.split(/[；;]+/)) push(part);
  }
  return {
    primary: all[0] || (diagnosis || '').replace(/[\r\n]+/g, ' ').trim(),
    all,
  };
}

export function extractBriefingMarkdown(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const sentinelIdx = trimmed.indexOf('===IMPORT-JSON===');
  const body = sentinelIdx >= 0 ? trimmed.slice(0, sentinelIdx).trim() : trimmed;
  const i = body.search(/(^|\n)\s*(#+\s*交班|#*\s*病患摘要)/);
  return i > 0 ? body.slice(i).trimStart() : body;
}

export function extractBriefingImportJson(raw: string): Record<string, any> | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const sentinelIdx = trimmed.indexOf('===IMPORT-JSON===');
  if (sentinelIdx < 0) return null;
  let jsonPart = trimmed.slice(sentinelIdx + '===IMPORT-JSON==='.length).trim();
  jsonPart = jsonPart.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = jsonPart.indexOf('{');
  const end = jsonPart.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(jsonPart.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractBriefingDiagnosis(raw: string): string {
  const parsed = extractBriefingImportJson(raw);
  if (!parsed || typeof parsed.diagnosis !== 'string') return '';
  return parsed.diagnosis.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function applyAiDiagnosisToPatient(
  currentDiagnosis?: string,
  currentProblems?: string[],
  aiDiagnosis?: string
): string {
  const cleanAi = (aiDiagnosis || '').replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const { all } = splitDiagnosisProblems(currentDiagnosis, currentProblems);
  if (!cleanAi) return all.length > 0 ? all.join('；') : (currentDiagnosis || '').trim();

  const norm = (s: string) => s.toLowerCase().replace(/[\s,;；，.]+/g, '');
  const seen = new Set<string>([norm(cleanAi)]);
  const merged = [cleanAi];
  for (const item of all) {
    const k = norm(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    merged.push(item);
  }
  return merged.join('；');
}

/**
 * 計算病患臨床資料（診斷/問題清單/手術/用藥/檢驗/檢查）的穩定指紋，
 * 用於每日 07:00 自動更新時判斷是否有新資料；無變動則跳過重跑 GMR 交班。
 */
export function computeClinicalDataHash(
  p: Pick<Patient, 'diagnosis' | 'problems' | 'opDate' | 'opProcedure' | 'medications' | 'labTests' | 'examinations'>
): string {
  const payload = JSON.stringify({
    dx: (p.diagnosis || '').trim(),
    probs: (p.problems || []).map(s => s.trim()).filter(Boolean),
    opD: (p.opDate || '').trim(),
    opP: (p.opProcedure || '').trim(),
    meds: (p.medications || [])
      .map(m => `${(m.name || '').trim()}|${(m.dose || '').trim()}|${(m.frequency || '').trim()}|${(m.route || '').trim()}|${(m.startDate || '').trim()}|${(m.endDate || '').trim()}`)
      .sort(),
    labs: (p.labTests || [])
      .map(l => `${(l.orderedDate || '').trim()}|${(l.name || '').trim()}|${(l.value || '').trim()}|${(l.unit || '').trim()}|${l.status || ''}|${l.abnormalDir || ''}`)
      .sort(),
    exams: (p.examinations || [])
      .map(e => `${(e.orderedDate || '').trim()}|${(e.name || '').trim()}|${e.status || ''}|${(e.finding || '').trim()}|${e.isAbnormal ? '1' : '0'}`)
      .sort(),
  });
  // Dual FNV-1a 32-bit hash -> 16-char hex string
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface PatientSyncMeta {
  hisSyncedAt?: string;
  briefingUpdatedAt?: string;
  briefingDataHash?: string;
  aiDiagnosis?: string;
  nursing?: HisNursingData;
  allergies?: HisAllergyItem[];
  media?: HisMediaItem[];
}

const SYNC_META_KEY = 'ent_his_sync_meta';

export function loadPatientSyncMeta(patientId: string): PatientSyncMeta {
  try {
    const raw = localStorage.getItem(SYNC_META_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw);
    return (all && typeof all[patientId] === 'object' && all[patientId]) ? all[patientId] : {};
  } catch {
    return {};
  }
}

export function savePatientSyncMeta(patientId: string, patch: Partial<PatientSyncMeta>): void {
  if (!patientId) return;
  try {
    const raw = localStorage.getItem(SYNC_META_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[patientId] = { ...(all[patientId] || {}), ...patch };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

export function hisInpatientToPatient(hp: HisInpatient): Patient {
  const { primary, all } = splitDiagnosisProblems(hp.fallbackDiagnosis, hp.problems);
  return {
    id: '',
    name: hp.name || 'Unknown',
    bedNumber: hp.bedNumber || 'N/A',
    age: typeof hp.age === 'number' ? hp.age : 0,
    gender: hp.gender === 'Female' ? 'Female' : (hp.gender === 'Other' ? 'Other' : 'Male'),
    chartNumber: hp.chartNumber || '',
    admissionDate: hp.admissionDate || new Date().toISOString().split('T')[0],
    // Firestore 安全規則只允許既有欄位，多筆問題以「；」存於 diagnosis，UI 端由 splitDiagnosisProblems 拆出主診斷與問題按鈕
    diagnosis: all.length > 0 ? all.join('；') : primary,
    status: 'Stable',
    secondLine: hp.isSecondary ? (hp.doctorName || hp.doctorCode || '他科') : '',
    medications: [],
    labTests: [],
    examinations: [],
    dailyChecks: [],
  };
}

/**
 * 將醫院系統抓回的詳情智慧合併進既有 Patient，
 * 保留使用者手動新增的用藥/檢驗/檢查與所有查房待辦 (dailyChecks) / 交班報告 (briefing)。
 */
export function mergeHisDetailIntoPatient(
  patient: Patient,
  detail: HisPatientDetail,
  opts?: { aiDiagnosis?: string }
): Patient {
  // 1. 診斷：問題清單有內容時以「；」存入 diagnosis（UI 主診斷只顯示第 1 項，其餘放問題按鈕）；
  //    若已有 AI 維護的精簡主診斷，保留其為第 1 項，後方維持最新 HIS 問題清單。
  const savedAiDx = (opts?.aiDiagnosis ?? (typeof localStorage !== 'undefined' ? loadPatientSyncMeta(patient.id).aiDiagnosis : '') ?? '').trim();
  const hasIncomingDx = (Array.isArray(detail.problems) && detail.problems.length > 0) || Boolean(detail.diagnosis?.trim());
  const split = hasIncomingDx
    ? splitDiagnosisProblems(detail.diagnosis, detail.problems)
    : splitDiagnosisProblems(patient.diagnosis, patient.problems);
  const rawHisDx = hasIncomingDx
    ? (split.all.length > 0 ? split.all.join('；') : (split.primary || patient.diagnosis))
    : patient.diagnosis;
  const diagnosis = savedAiDx
    ? applyAiDiagnosisToPatient(rawHisDx, split.all, savedAiDx)
    : rawHisDx;

  // 1b. 手術紀錄（OR系統）：有抓到時更新，否則保留原本資料
  const opDate = detail.opDate?.trim() ? detail.opDate.trim() : patient.opDate;
  const opProcedure = detail.opProcedure?.trim() ? detail.opProcedure.trim() : patient.opProcedure;

  // 2. 用藥：保留非 HIS 來源的手動用藥 + 用最新 HIS 現行用藥取代舊的 his-med-*
  const manualMeds = (patient.medications || []).filter(m => !m.id.startsWith('his-med-'));
  const manualMedKeys = new Set(manualMeds.map(m => `${m.name.toLowerCase()}|${m.startDate}`));
  const hisMeds = (detail.medications || []).filter(m => !manualMedKeys.has(`${m.name.toLowerCase()}|${m.startDate}`));
  const medications = [...manualMeds, ...hisMeds];

  // 3. 檢驗：依 id 或 (正規化名稱 + orderedDate) 去重，HIS 有新結果則更新（跨檢驗碼／舊全名會自動合併）
  const labKeyOf = (l: LabTest) => `${normalizeLabName(l.name).toLowerCase()}|${l.orderedDate}`;
  const labMap = new Map<string, LabTest>();
  for (const l of patient.labTests || []) {
    labMap.set(labKeyOf(l), l);
  }
  for (const l of detail.labTests || []) {
    const key = labKeyOf(l);
    const prev = labMap.get(key);
    if (prev) {
      labMap.set(key, {
        ...prev,
        ...l,
        id: prev.id,
        rawName: l.rawName || prev.rawName || (prev.name !== l.name ? prev.name : undefined),
      });
    } else {
      labMap.set(key, l);
    }
  }
  const labTests = Array.from(labMap.values());

  // 4. 檢查：依 id 或 (name + orderedDate) 去重，保留已填的 finding / category
  const examMap = new Map<string, Examination>();
  for (const e of patient.examinations || []) {
    const key = e.id.startsWith('his-') ? e.id : `${e.name.toLowerCase()}|${e.orderedDate}`;
    examMap.set(key, e);
  }
  for (const e of detail.examinations || []) {
    const altKey = `${e.name.toLowerCase()}|${e.orderedDate}`;
    const existing = examMap.get(e.id) || examMap.get(altKey);
    if (existing) {
      const targetKey = examMap.has(e.id) ? e.id : altKey;
      examMap.set(targetKey, {
        ...existing,
        ...e,
        id: existing.id,
        finding: e.finding || existing.finding,
        category: existing.category || e.category,
      });
    } else {
      examMap.set(e.id, e);
    }
  }
  const examinations = Array.from(examMap.values());

  return {
    ...patient,
    diagnosis,
    opDate,
    opProcedure,
    medications,
    labTests,
    examinations,
  };
}
