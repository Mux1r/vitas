import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mic,
  Square,
  Upload,
  Sparkles,
  Loader2,
  X,
  Copy,
  Check,
  LogOut,
  ListPlus,
  Trash2,
} from 'lucide-react';
import * as anim from '../motion';
import { Patient } from '../types';
import {
  loadHisConfig,
  generateHisBriefing,
} from '../services/hisService';
import {
  SpeechAuthError,
  SpeechNoteFormat,
  buildWardRoundVoicePrompt,
  clearSpeechLabAuth,
  fetchSpeechLabFormats,
  generateSpeechLabFormatNote,
  getSpeechLabUser,
  isSpeechLabLoggedIn,
  loginSpeechLab,
  parseWardRoundAiOutput,
  pickSupportedAudioMime,
  transcribeSpeechAudio,
} from '../services/speechLabService';
import { format } from 'date-fns';

interface SpeechRoundModalProps {
  open: boolean;
  patient: Patient;
  briefingPrompt: string;
  onClose: () => void;
  onApply: (payload: { briefing?: string; aiDiagnosis?: string; todos?: string[] }) => void;
}

function fmtTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function SpeechRoundModal({
  open,
  patient,
  briefingPrompt,
  onClose,
  onApply,
}: SpeechRoundModalProps) {
  const [authed, setAuthed] = useState(isSpeechLabLoggedIn);
  const [userName, setUserName] = useState(() => getSpeechLabUser()?.display_name || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');

  const [transcript, setTranscript] = useState('');
  const [recordIds, setRecordIds] = useState<string[]>([]);
  const [formats, setFormats] = useState<SpeechNoteFormat[]>([]);
  const [selectedFormat, setSelectedFormat] = useState('__vitas__');

  const [generatedBriefing, setGeneratedBriefing] = useState('');
  const [generatedDiagnosis, setGeneratedDiagnosis] = useState('');
  const [generatedTodos, setGeneratedTodos] = useState<{ text: string; checked: boolean }[]>([]);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'' | 'transcript' | 'note'>('');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopRecordingTracks = () => {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    try { streamRef.current?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ }
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
  };

  useEffect(() => {
    if (!open) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch { /* ignore */ }
      }
      stopRecordingTracks();
      return;
    }
    const logged = isSpeechLabLoggedIn();
    setAuthed(logged);
    setUserName(getSpeechLabUser()?.display_name || '');
    setError('');
    setStatusText('');
    if (logged && formats.length === 0) {
      fetchSpeechLabFormats().then(setFormats).catch(() => {});
    }
  }, [open]);

  // Reset draft when switching to another patient
  useEffect(() => {
    setTranscript('');
    setRecordIds([]);
    setGeneratedBriefing('');
    setGeneratedDiagnosis('');
    setGeneratedTodos([]);
    setHasGenerated(false);
    setError('');
    setStatusText('');
  }, [patient.id]);

  useEffect(() => () => { stopRecordingTracks(); }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoggingIn(true);
    setError('');
    try {
      const res = await loginSpeechLab(username, password);
      setAuthed(true);
      setUserName(res.user?.display_name || username.trim());
      setPassword('');
      fetchSpeechLabFormats().then(setFormats).catch(() => {});
    } catch (err: any) {
      setError(err?.message || '登入失敗');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearSpeechLabAuth();
    setAuthed(false);
    setUserName('');
    setFormats([]);
  };

  const uploadBlob = async (blob: Blob, filename: string) => {
    setTranscribing(true);
    setError('');
    setStatusText('語音轉文字中…');
    try {
      const res = await transcribeSpeechAudio(blob, filename, { deleteAudio: true });
      const text = (res.transcript || '').trim();
      if (text) {
        setTranscript(prev => (prev.trim() ? `${prev.trim()}\n${text}` : text));
      }
      if (res.id) setRecordIds(prev => [...prev, res.id]);
      setStatusText(res.elapsedMs ? `辨識完成 (${(res.elapsedMs / 1000).toFixed(1)}s)` : '辨識完成');
    } catch (err: any) {
      if (err instanceof SpeechAuthError) {
        setAuthed(false);
        setUserName('');
      }
      setError(err?.message || '語音辨識失敗');
      setStatusText('');
    } finally {
      setTranscribing(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      try { recorderRef.current?.stop(); } catch { stopRecordingTracks(); }
      return;
    }
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('此瀏覽器不支援麥克風錄音，請改用上傳音檔');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const { mimeType, ext } = pickSupportedAudioMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const actualMime = recorder.mimeType || mimeType || 'audio/webm';
        const actualExt = actualMime.includes('mp4') || actualMime.includes('aac')
          ? '.m4a'
          : actualMime.includes('ogg') ? '.ogg' : ext;
        const blob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];
        stopRecordingTracks();
        if (blob.size > 0) void uploadBlob(blob, `round${actualExt}`);
      };

      recorder.start(1000);
      setRecording(true);
      setElapsedSec(0);
      setStatusText('錄音中…');
      const startAt = Date.now();
      timerRef.current = window.setInterval(() => {
        setElapsedSec((Date.now() - startAt) / 1000);
      }, 500);
    } catch (err: any) {
      stopRecordingTracks();
      setError(err?.message || '無法啟用麥克風');
    }
  };

  const handleGenerate = async () => {
    const cleanTranscript = transcript.trim();
    if (!cleanTranscript) {
      setError('請先錄音或輸入查房逐字稿');
      return;
    }
    setGenerating(true);
    setError('');
    setStatusText(selectedFormat === '__vitas__' ? '生成 Vitas 交班與待辦中…' : `生成 ${selectedFormat} 中…`);
    try {
      if (selectedFormat === '__vitas__') {
        const cfg = loadHisConfig();
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const promptText = buildWardRoundVoicePrompt(briefingPrompt, todayStr);
        const patientHeader = [
          patient.bedNumber ? `床號 ${patient.bedNumber}` : '',
          patient.name || '',
          patient.age ? `${patient.age}${patient.gender === 'Female' ? 'F' : 'M'}` : '',
          patient.diagnosis ? `診斷：${patient.diagnosis}` : '',
          patient.opProcedure ? `術式：${patient.opProcedure}${patient.opDate ? ` (${patient.opDate})` : ''}` : '',
        ].filter(Boolean).join(' · ');
        const extraNotes = `【病患摘要】${patientHeader}\n\n【查房語音紀錄 (${todayStr})】\n${cleanTranscript}`;
        const res = await generateHisBriefing(cfg.baseUrl, {
          chartNumber: patient.chartNumber || '',
          division: cfg.division || '330',
          promptText,
          extraNotes,
        });
        const parsed = parseWardRoundAiOutput(res.output || '');
        if (!parsed.briefing && parsed.todos.length === 0) {
          setError('AI 回傳空白，請重試');
        } else {
          setGeneratedBriefing(parsed.briefing || res.output || '');
          setGeneratedDiagnosis(parsed.aiDiagnosis || '');
          setGeneratedTodos(parsed.todos.map(text => ({ text, checked: true })));
          setHasGenerated(true);
          setStatusText('已生成我的格式');
        }
      } else {
        if (recordIds.length === 0) {
          setError('SpeechLab 模板需由本次錄音／音檔產生，或改選「我的格式 (Vitas)」');
          return;
        }
        const res = await generateSpeechLabFormatNote(recordIds, selectedFormat);
        setGeneratedBriefing(res.content || '');
        setGeneratedDiagnosis('');
        setGeneratedTodos([]);
        setHasGenerated(true);
        setStatusText('已生成筆記');
      }
    } catch (err: any) {
      if (err instanceof SpeechAuthError) {
        setAuthed(false);
        setUserName('');
      }
      setError(err?.message || 'AI 生成失敗');
      setStatusText('');
    } finally {
      setGenerating(false);
    }
  };

  const handleQuickAddTodos = () => {
    const lines = transcript
      .split(/\r?\n|(?<=[。；;])\s*/)
      .map(s => s.replace(/^[-•・\d.\s]+/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    onApply({ todos: lines });
    onClose();
  };

  const handleApplyGenerated = () => {
    const chosenTodos = generatedTodos.filter(t => t.checked).map(t => t.text);
    onApply({
      briefing: generatedBriefing.trim() || undefined,
      aiDiagnosis: generatedDiagnosis || undefined,
      todos: chosenTodos.length > 0 ? chosenTodos : undefined,
    });
    onClose();
  };

  const copyText = (text: string, key: 'transcript' | 'note') => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="查房語音">
          <motion.div {...anim.scrim} className="absolute inset-0 scrim" onClick={() => { if (!recording && !transcribing && !generating) onClose(); }} />
          <motion.div
            {...anim.modal}
            className="relative glass-modal w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-natural-100">
              <div className="flex items-center gap-2 min-w-0">
                <Mic className="w-4 h-4 text-main-600 shrink-0" />
                <h3 className="font-serif font-bold text-natural-900 truncate">查房語音</h3>
                <span className="text-xs font-medium text-natural-500 truncate">
                  {patient.bedNumber ? `${patient.bedNumber} ` : ''}{patient.name}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {authed && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="登出 SpeechLab"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-natural-500 hover:bg-natural-100"
                  >
                    <span className="max-w-[72px] truncate">{userName || '已登入'}</span>
                    <LogOut className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="關閉"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-natural-400 hover:bg-natural-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5">
              {error && (
                <p className="shake text-xs text-alert-700 bg-alert-50 border border-alert-200/70 rounded-xl px-3 py-2">
                  {error}
                </p>
              )}

              {!authed ? (
                <form onSubmit={handleLogin} className="space-y-3 py-2">
                  <div>
                    <label className="block text-xs font-semibold text-natural-600 mb-1">SpeechLab 帳號</label>
                    <input
                      type="text"
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      autoComplete="username"
                      required
                      autoFocus
                      className="w-full h-10 px-3 rounded-xl border border-natural-200 bg-white/80 text-sm text-natural-900 focus:outline-none focus:border-main-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-natural-600 mb-1">密碼</label>
                    <input
                      type="password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                      className="w-full h-10 px-3 rounded-xl border border-natural-200 bg-white/80 text-sm text-natural-900 focus:outline-none focus:border-main-400"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loggingIn}
                    className="w-full h-10 rounded-xl bg-main-600 hover:bg-main-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {loggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    {loggingIn ? '登入中…' : '登入'}
                  </button>
                </form>
              ) : (
                <>
                  {/* Recorder Controls */}
                  <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-natural-50/80 border border-natural-100">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={toggleRecording}
                        disabled={transcribing || generating}
                        aria-label={recording ? '停止錄音' : '開始錄音'}
                        className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 text-white transition shadow-sm disabled:opacity-45 ${
                          recording
                            ? 'bg-alert-500 ring-4 ring-alert-500/20 animate-pulse'
                            : 'bg-main-600 hover:bg-main-700'
                        }`}
                      >
                        {transcribing ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : recording ? (
                          <Square className="w-4 h-4 fill-current" />
                        ) : (
                          <Mic className="w-5 h-5" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div className="font-mono text-base font-bold text-natural-900 tabular-nums">
                          {fmtTimer(elapsedSec)}
                        </div>
                        <div className="text-xs text-natural-500 truncate">
                          {statusText || (recording ? '錄音中…' : '點擊開始查房錄音')}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void uploadBlob(f, f.name);
                        }}
                      />
                      <button
                        type="button"
                        disabled={recording || transcribing || generating}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-natural-200 bg-white/80 text-xs font-semibold text-natural-700 hover:bg-natural-100 disabled:opacity-45"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        音檔
                      </button>
                    </div>
                  </div>

                  {/* Transcript Box */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-natural-600">逐字稿</span>
                      <div className="flex items-center gap-1">
                        {transcript && (
                          <>
                            <button
                              type="button"
                              onClick={() => copyText(transcript, 'transcript')}
                              className="inline-flex items-center gap-1 px-2 h-7 rounded-lg text-xs text-natural-500 hover:bg-natural-100"
                            >
                              {copiedKey === 'transcript' ? <Check className="w-3.5 h-3.5 text-main-600" /> : <Copy className="w-3.5 h-3.5" />}
                              複製
                            </button>
                            <button
                              type="button"
                              onClick={() => { setTranscript(''); setRecordIds([]); setHasGenerated(false); }}
                              className="inline-flex items-center gap-1 px-2 h-7 rounded-lg text-xs text-natural-400 hover:text-alert-600 hover:bg-alert-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <textarea
                      value={transcript}
                      onChange={e => setTranscript(e.target.value)}
                      rows={4}
                      placeholder="查房語音逐字稿…"
                      className="w-full p-3 rounded-xl border border-natural-200 bg-white/80 text-sm text-natural-900 leading-relaxed resize-y focus:outline-none focus:border-main-400"
                    />
                  </div>

                  {/* AI Generation Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedFormat}
                      onChange={e => setSelectedFormat(e.target.value)}
                      aria-label="輸出格式"
                      className="flex-1 min-w-[150px] h-9 px-2.5 rounded-xl border border-natural-200 bg-white/80 text-xs font-semibold text-natural-800 focus:outline-none focus:border-main-400"
                    >
                      <option value="__vitas__">我的格式（交班 + 待辦）</option>
                      {formats.map(f => (
                        <option key={f.name} value={f.name}>SpeechLab：{f.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!transcript.trim() || recording || transcribing || generating}
                      onClick={handleGenerate}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-main-600 hover:bg-main-700 text-white text-xs font-bold disabled:opacity-45"
                    >
                      {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {generating ? '生成中…' : 'AI 生成筆記'}
                    </button>
                    <button
                      type="button"
                      disabled={!transcript.trim() || recording || transcribing || generating}
                      onClick={handleQuickAddTodos}
                      title="直接加入今日待辦"
                      className="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl border border-natural-200 bg-white/80 text-xs font-semibold text-natural-700 hover:bg-natural-100 disabled:opacity-45"
                    >
                      <ListPlus className="w-3.5 h-3.5 text-main-600" />
                      加待辦
                    </button>
                  </div>

                  {/* Generated Preview */}
                  {hasGenerated && (
                    <div className="space-y-2.5 pt-2 border-t border-natural-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-main-700">AI 生成結果</span>
                        <button
                          type="button"
                          onClick={() => copyText(generatedBriefing, 'note')}
                          className="inline-flex items-center gap-1 px-2 h-7 rounded-lg text-xs text-natural-500 hover:bg-natural-100"
                        >
                          {copiedKey === 'note' ? <Check className="w-3.5 h-3.5 text-main-600" /> : <Copy className="w-3.5 h-3.5" />}
                          複製
                        </button>
                      </div>
                      <textarea
                        value={generatedBriefing}
                        onChange={e => setGeneratedBriefing(e.target.value)}
                        rows={7}
                        className="w-full p-3 rounded-xl border border-main-200 bg-main-50/30 text-sm text-natural-900 leading-relaxed resize-y focus:outline-none focus:border-main-400"
                      />
                      {generatedTodos.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs font-bold text-natural-600">今日待辦 ({generatedTodos.filter(t => t.checked).length})</div>
                          <div className="space-y-1">
                            {generatedTodos.map((item, idx) => (
                              <label key={idx} className="flex items-start gap-2 px-2.5 py-1.5 rounded-xl bg-natural-50/80 text-xs text-natural-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={item.checked}
                                  onChange={e => setGeneratedTodos(prev => prev.map((x, i) => i === idx ? { ...x, checked: e.target.checked } : x))}
                                  className="mt-0.5 accent-main-600"
                                />
                                <span className="flex-1 leading-snug">{item.text}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            {authed && hasGenerated && (
              <div className="shrink-0 flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-natural-100 bg-natural-50/50">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3.5 rounded-xl text-xs font-semibold text-natural-600 hover:bg-natural-100"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleApplyGenerated}
                  className="h-9 px-4 rounded-xl bg-main-600 hover:bg-main-700 text-white text-xs font-bold"
                >
                  套用到交班與待辦
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
