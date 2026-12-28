import {
  isClusterBaseUrl,
  loadHisConfig,
  loadHisPin,
  resolveHisClusterNode,
  extractBriefingMarkdown,
  extractBriefingImportJson,
  extractBriefingDiagnosis,
} from './hisService';

const FLAG_KEY = 'enable_speechlab';
const TOKEN_KEY = 'vitas_speech_token';
const REFRESH_KEY = 'vitas_speech_refresh';
const USER_KEY = 'vitas_speech_user';
const DEVICE_KEY = 'vitas_speech_device_id';

function syncSpeechLabFlagFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const q = url.searchParams.get('speech');
    if (q === '1' || q === 'true') {
      localStorage.setItem(FLAG_KEY, '1');
      url.searchParams.delete('speech');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } else if (q === '0' || q === 'false') {
      localStorage.removeItem(FLAG_KEY);
      url.searchParams.delete('speech');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch { /* ignore */ }
}
syncSpeechLabFlagFromUrl();

export function isSpeechLabEnabled(): boolean {
  try { return localStorage.getItem(FLAG_KEY) === '1'; } catch { return false; }
}

export interface SpeechLabUser {
  id?: string;
  display_name?: string;
  user_role?: string;
}

export interface SpeechTranscribeResult {
  id: string;
  status: string;
  short_title: string;
  transcript: string;
  audio_duration_sec?: number;
  elapsedMs?: number;
}

export interface SpeechNoteFormat {
  name: string;
}

export class SpeechAuthError extends Error {
  signedInElsewhere: boolean;
  constructor(message: string, signedInElsewhere = false) {
    super(message);
    this.signedInElsewhere = signedInElsewhere;
  }
}

function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `vitas-${Math.random().toString(36).slice(2)}${Date.now()}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return `vitas-${Date.now()}`;
  }
}

function getDeviceType(): 'mobile' | 'computer' {
  if (typeof navigator === 'undefined') return 'computer';
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'mobile' : 'computer';
}

export function getSpeechLabToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function getSpeechLabRefreshToken(): string {
  try { return localStorage.getItem(REFRESH_KEY) || ''; } catch { return ''; }
}

export function getSpeechLabUser(): SpeechLabUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function isSpeechLabLoggedIn(): boolean {
  return Boolean(getSpeechLabToken());
}

function saveSpeechLabAuth(accessToken: string, refreshToken?: string, user?: SpeechLabUser | null): void {
  try {
    if (accessToken) localStorage.setItem(TOKEN_KEY, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    if (user !== undefined) localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* ignore */ }
}

export function clearSpeechLabAuth(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
}

async function resolveNodeUrl(): Promise<string> {
  const cfg = loadHisConfig();
  const base = (cfg.baseUrl || '').trim().replace(/\/+$/, '');
  if (!isClusterBaseUrl(base)) return base;
  return resolveHisClusterNode();
}

function baseHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = {};
  const pin = loadHisPin();
  if (pin) h['X-OR-PIN'] = pin;
  if (token) h['X-SpeechLab-Token'] = token;
  return h;
}

export async function loginSpeechLab(username: string, password: string): Promise<{ access_token: string; user: SpeechLabUser | null }> {
  const node = await resolveNodeUrl();
  const res = await fetch(`${node}/api/speech/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...baseHeaders() },
    body: JSON.stringify({
      username: username.trim(),
      password,
      device_id: getDeviceId(),
      device_type: getDeviceType(),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error || 'SpeechLab 登入失敗');
  }
  const user: SpeechLabUser | null = data.user || null;
  saveSpeechLabAuth(data.access_token, data.refresh_token || '', user);
  return { access_token: data.access_token, user };
}

async function refreshAccessToken(node: string): Promise<string | null> {
  const rt = getSpeechLabRefreshToken();
  if (!rt) return null;
  try {
    const res = await fetch(`${node}/api/speech/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...baseHeaders() },
      body: JSON.stringify({ refresh_token: rt }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      clearSpeechLabAuth();
      return null;
    }
    saveSpeechLabAuth(data.access_token, data.refresh_token || rt);
    return data.access_token;
  } catch {
    return null;
  }
}

async function speechRequest<T>(path: string, init: RequestInit = {}, timeoutMs = 180000): Promise<T> {
  const token = getSpeechLabToken();
  if (!token) throw new SpeechAuthError('請先登入 SpeechLab');
  const node = await resolveNodeUrl();

  const exec = async (tok: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${node}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          ...baseHeaders(tok),
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    } catch (err: any) {
      if (err?.name === 'AbortError') throw new Error('語音辨識逾時，請稍後再試');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let { res, data } = await exec(token);
  if (res.status === 401 && data?.speechAuthError) {
    if (!data?.signedInElsewhere) {
      const nextTok = await refreshAccessToken(node);
      if (nextTok) {
        ({ res, data } = await exec(nextTok));
      }
    } else {
      clearSpeechLabAuth();
    }
    if (res.status === 401 && data?.speechAuthError) {
      clearSpeechLabAuth();
      throw new SpeechAuthError(data?.error || 'SpeechLab 登入逾時，請重新登入', Boolean(data?.signedInElsewhere));
    }
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function transcribeSpeechAudio(
  audioBlob: Blob,
  filename = 'recording.webm',
  opts?: { deleteAudio?: boolean }
): Promise<SpeechTranscribeResult> {
  const qs = new URLSearchParams({
    filename,
    delete_audio: opts?.deleteAudio === false ? '0' : '1',
  });
  return speechRequest<SpeechTranscribeResult>(
    `/api/speech/transcribe?${qs.toString()}`,
    {
      method: 'POST',
      headers: { 'Content-Type': audioBlob.type || 'audio/webm' },
      body: audioBlob,
    },
    180000
  );
}

export async function fetchSpeechLabFormats(): Promise<SpeechNoteFormat[]> {
  const data = await speechRequest<{ noteFormats?: any[] }>('/api/speech/formats', { method: 'GET' }, 15000);
  const raw = Array.isArray(data?.noteFormats) ? data.noteFormats : [];
  return raw
    .map(f => ({ name: typeof f === 'string' ? f : String(f?.name || f?.title || '').trim() }))
    .filter(f => Boolean(f.name));
}

export async function generateSpeechLabFormatNote(
  recordIds: string[],
  noteFormatName: string
): Promise<{ title: string; content: string }> {
  return speechRequest<{ title: string; content: string }>(
    '/api/speech/note',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record_ids: recordIds, note_format_name: noteFormatName }),
    },
    180000
  );
}

export function buildWardRoundVoicePrompt(baseBriefingPrompt: string, todayStr: string): string {
  return `${baseBriefingPrompt.trimEnd()}

═══════════════════════════════════════════════
 查房語音優先規則
═══════════════════════════════════════════════
補充資料中附有【查房語音紀錄 (${todayStr})】，為醫師今日實際床邊查房口述。
1. 語音中提及的今日臨床發現、傷口/管路狀態、處置決定與後續計畫，優先整合進「## 交班」與「## 管路 / 傷口」。
2. 語音中提及要追蹤、開單、拔管、換藥、溝通、預計出院等事項，請條列進 JSON 段的 dailyChecks（date 填 ${todayStr}T09:00:00Z，每項一則 notes）。
3. 語音辨識若有明顯同音醫學錯字（如藥名/解剖名詞），請依病歷脈絡校正為正確臨床名詞，勿杜撰語音與病歷皆未提及的事實。
`;
}

export interface ParsedWardRoundAiResult {
  briefing: string;
  aiDiagnosis: string;
  todos: string[];
  raw: string;
}

export function parseWardRoundAiOutput(raw: string): ParsedWardRoundAiResult {
  const briefing = extractBriefingMarkdown(raw || '');
  const aiDiagnosis = extractBriefingDiagnosis(raw || '');
  const json = extractBriefingImportJson(raw || '');
  const todos: string[] = [];
  if (json && Array.isArray(json.dailyChecks)) {
    const seen = new Set<string>();
    for (const c of json.dailyChecks) {
      if (!c || !Array.isArray(c.notes)) continue;
      for (const n of c.notes) {
        const text = (typeof n === 'string' ? n : String(n?.text || '')).trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          todos.push(text);
        }
      }
    }
  }
  return { briefing, aiDiagnosis, todos, raw };
}

export function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: '.m4a' };
  }
  const candidates = [
    { mimeType: 'audio/webm;codecs=opus', ext: '.webm' },
    { mimeType: 'audio/webm', ext: '.webm' },
    { mimeType: 'audio/mp4', ext: '.m4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: '.ogg' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: '', ext: '.webm' };
}
