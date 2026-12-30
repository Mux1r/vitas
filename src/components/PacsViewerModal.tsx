import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Minus,
  ZoomIn,
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  ExternalLink,
  Loader2,
  Image as ImageIcon,
  Camera,
  Sun,
  Contrast,
  Settings,
} from 'lucide-react';
import {
  fetchHisPacsList,
  fetchHisPacsImageBlobUrl,
  fetchHisMediaBlobUrl,
  loadHisConfig,
  resolveHisClusterNode,
  isClusterBaseUrl,
  PacsImageItem,
  PacsSeries,
  HisMediaItem,
  ViewerSwitchTarget,
} from '../services/hisService';

interface Props {
  chartNumber: string;
  mode?: 'pacs' | 'photo';
  an?: string;
  title: string;
  photos?: HisMediaItem[];
  initialPhotoIndex?: number;
  photoNodeUrl?: string;
  activeSwitchId?: string;
  switchTargets?: ViewerSwitchTarget[];
  onClose: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export default function PacsViewerModal({
  chartNumber,
  mode: initialMode = 'pacs',
  an: initialAn = '',
  title: initialTitle,
  photos: initialPhotos = [],
  initialPhotoIndex = 0,
  photoNodeUrl: initialPhotoNodeUrl = '',
  activeSwitchId: initialSwitchId,
  switchTargets = [],
  onClose,
}: Props) {
  const buildInitialTarget = (): ViewerSwitchTarget => {
    if (initialMode === 'photo') {
      return {
        id: initialSwitchId || 'photo:all',
        kind: 'photo',
        title: initialTitle,
        items: initialPhotos,
        initialIndex: initialPhotoIndex,
        nodeUrl: initialPhotoNodeUrl,
      };
    }
    return {
      id: initialSwitchId || `pacs:${initialAn}`,
      kind: 'pacs',
      an: initialAn,
      title: initialTitle,
    };
  };

  const [activeTarget, setActiveTarget] = useState<ViewerSwitchTarget>(buildInitialTarget);
  const [switchMenuOpen, setSwitchMenuOpen] = useState(false);

  const normalizedTargets = useMemo<ViewerSwitchTarget[]>(() => {
    if (switchTargets.some(t => t.id === activeTarget.id)) return switchTargets;
    return [activeTarget, ...switchTargets];
  }, [switchTargets, activeTarget]);

  const currentSwitchIdx = useMemo(
    () => normalizedTargets.findIndex(t => t.id === activeTarget.id),
    [normalizedTargets, activeTarget.id]
  );

  const isPhotoMode = activeTarget.kind === 'photo';
  const activePhotos = isPhotoMode ? activeTarget.items : [];

  const [loading, setLoading] = useState(!isPhotoMode);
  const [error, setError] = useState<string | null>(null);
  const [allImages, setAllImages] = useState<PacsImageItem[]>([]);
  const [series, setSeries] = useState<PacsSeries[]>([]);
  const [activeSeriesId, setActiveSeriesId] = useState<string>('ALL');
  const [nodeUrl, setNodeUrl] = useState(initialPhotoNodeUrl);
  const [idx, setIdx] = useState(isPhotoMode ? clamp(initialPhotoIndex, 0, Math.max(0, initialPhotos.length - 1)) : 0);

  const pacsImages = useMemo(
    () => (activeSeriesId === 'ALL' ? allImages : (series.find(s => s.id === activeSeriesId)?.images || allImages)),
    [activeSeriesId, allImages, series]
  );
  const totalCount = isPhotoMode ? activePhotos.length : pacsImages.length;

  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [photoThumbUrls, setPhotoThumbUrls] = useState<Record<string, string>>({});

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [bri, setBri] = useState(100);
  const [con, setCon] = useState(100);
  const [rot, setRot] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [invert, setInvert] = useState(false);

  const blobCacheRef = useRef<Map<string, string>>(new Map());
  const inflightRef = useRef<Map<string, Promise<string>>>(new Map());
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const unmountedRef = useRef(false);
  const seqRef = useRef(0);
  const preloadGenRef = useRef(0);
  const holdDelayRef = useRef<number | null>(null);
  const holdTickRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdDelayRef.current !== null) { window.clearTimeout(holdDelayRef.current); holdDelayRef.current = null; }
    if (holdTickRef.current !== null) { window.clearInterval(holdTickRef.current); holdTickRef.current = null; }
  };

  const startHold = (delta: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    stopHold();
    setIdx(cur => clamp(cur + delta, 0, Math.max(0, totalCount - 1)));
    holdDelayRef.current = window.setTimeout(() => {
      holdTickRef.current = window.setInterval(() => {
        setIdx(cur => {
          const next = cur + delta;
          if (next < 0 || next >= totalCount) { stopHold(); return cur; }
          return next;
        });
      }, 75);
    }, 260);
  };

  useEffect(() => {
    const up = () => stopHold();
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);
    return () => {
      stopHold();
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
    };
  }, []);

  useEffect(() => {
    if (!switchMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitchMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [switchMenuOpen]);

  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef(0);
  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startDist: number;
    startZoom: number;
    swipeStartX: number;
    swipeStartY: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startDist: 0,
    startZoom: 1,
    swipeStartX: 0,
    swipeStartY: 0,
  });

  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => { panRef.current = pan; }, [pan]);

  useEffect(() => {
    unmountedRef.current = false;
    const cache = blobCacheRef.current;
    return () => {
      unmountedRef.current = true;
      preloadGenRef.current++;
      cache.forEach(u => URL.revokeObjectURL(u));
      cache.clear();
    };
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBri(100);
    setCon(100);
    setRot(0);
    setFlipH(false);
    setInvert(false);
  }, []);

  const switchToTarget = useCallback((target: ViewerSwitchTarget) => {
    setSwitchMenuOpen(false);
    setSettingsOpen(false);
    resetView();
    setActiveTarget(target);
  }, [resetView]);

  const stepSwitchTarget = useCallback((delta: number) => {
    if (normalizedTargets.length <= 1 || currentSwitchIdx < 0) return;
    const nextIdx = currentSwitchIdx + delta;
    if (nextIdx < 0 || nextIdx >= normalizedTargets.length) return;
    switchToTarget(normalizedTargets[nextIdx]);
  }, [normalizedTargets, currentSwitchIdx, switchToTarget]);

  // 切換 target（PACS 檢查或 MO23 相簿）時初始化清單與節點
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setImgSrc(null);
    setSettingsOpen(false);

    if (activeTarget.kind === 'photo') {
      setAllImages([]);
      setSeries([]);
      setActiveSeriesId('ALL');
      const startI = clamp(activeTarget.initialIndex || 0, 0, Math.max(0, activeTarget.items.length - 1));
      setIdx(startI);
      if (activeTarget.items.length === 0) {
        setLoading(false);
        setError('無臨床照片');
        return;
      }
      const presetNode = activeTarget.nodeUrl || initialPhotoNodeUrl || nodeUrl;
      if (presetNode) {
        setNodeUrl(presetNode);
        setLoading(false);
        return;
      }
      setLoading(true);
      const cfg = loadHisConfig();
      const resolveP = isClusterBaseUrl(cfg.baseUrl)
        ? resolveHisClusterNode()
        : Promise.resolve(cfg.baseUrl.trim().replace(/\/+$/, ''));
      resolveP
        .then(n => { if (!cancelled) setNodeUrl(n); })
        .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : '無法連線至院內節點'); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }

    // PACS 模式
    setLoading(true);
    setAllImages([]);
    setSeries([]);
    setActiveSeriesId('ALL');
    setIdx(0);

    const cfg = loadHisConfig();
    fetchHisPacsList(cfg.baseUrl, chartNumber, activeTarget.an)
      .then(res => {
        if (cancelled) return;
        setNodeUrl(res.nodeUrl);
        const imgs = res.images || [];
        const sers = res.series || [];
        setAllImages(imgs);
        setSeries(sers);
        if (sers.length > 1) {
          const firstMulti = sers.find(s => s.count > 1) || sers[0];
          setActiveSeriesId(firstMulti.id);
        } else {
          setActiveSeriesId('ALL');
        }
        if (imgs.length === 0) {
          setError('無 PACS 影像');
        }
      })
      .catch(err => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '查詢 PACS 影像失敗');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [chartNumber, activeTarget]);

  const loadPacsSliceBlob = async (nUrl: string, item: PacsImageItem, rows: number) => {
    const key = `pacs|${item.imageUrl}|${rows}`;
    const hit = blobCacheRef.current.get(key);
    if (hit) return hit;
    const pending = inflightRef.current.get(key);
    if (pending) return pending;
    const p = fetchHisPacsImageBlobUrl(nUrl, item.imageUrl, rows).then(url => {
      if (unmountedRef.current) {
        URL.revokeObjectURL(url);
        return '';
      }
      blobCacheRef.current.set(key, url);
      return url;
    });
    inflightRef.current.set(key, p);
    try { return await p; }
    finally { inflightRef.current.delete(key); }
  };

  const loadMediaBlob = async (nUrl: string, pathUrl: string) => {
    const key = `media|${pathUrl}`;
    const hit = blobCacheRef.current.get(key);
    if (hit) return hit;
    const pending = inflightRef.current.get(key);
    if (pending) return pending;
    const p = fetchHisMediaBlobUrl(nUrl, pathUrl).then(url => {
      if (unmountedRef.current) {
        URL.revokeObjectURL(url);
        return '';
      }
      blobCacheRef.current.set(key, url);
      return url;
    });
    inflightRef.current.set(key, p);
    try { return await p; }
    finally { inflightRef.current.delete(key); }
  };

  // 背景自動預載目前序列／相簿（3 條並行）
  useEffect(() => {
    if (!nodeUrl || totalCount <= 1) return;
    const gen = ++preloadGenRef.current;
    const order: number[] = [];
    for (let d = 1; d < totalCount; d++) {
      if (idx + d < totalCount) order.push(idx + d);
      if (idx - d >= 0) order.push(idx - d);
    }
    let cursor = 0;
    const workers = Math.min(3, order.length);
    for (let w = 0; w < workers; w++) {
      (async () => {
        while (cursor < order.length) {
          if (gen !== preloadGenRef.current) return;
          const k = order[cursor++];
          if (isPhotoMode) {
            const ph = activePhotos[k];
            if (!ph || blobCacheRef.current.has(`media|${ph.imageUrl}`)) continue;
            try { await loadMediaBlob(nodeUrl, ph.imageUrl); } catch {}
          } else {
            const target = pacsImages[k];
            if (!target || blobCacheRef.current.has(`pacs|${target.imageUrl}|1024`)) continue;
            try { await loadPacsSliceBlob(nodeUrl, target, 1024); } catch {}
          }
        }
      })();
    }
    return () => { preloadGenRef.current++; };
  }, [nodeUrl, isPhotoMode, activeSeriesId, pacsImages, activePhotos]);

  // 照片模式膠片縮圖列載入
  useEffect(() => {
    if (!isPhotoMode || !nodeUrl || activePhotos.length <= 1 || activePhotos.length > 40) return;
    let cancelled = false;
    activePhotos.forEach(ph => {
      const path = ph.thumbUrl || ph.imageUrl;
      const existing = blobCacheRef.current.get(`media|${path}`);
      if (existing) {
        setPhotoThumbUrls(prev => (prev[ph.uno] === existing ? prev : { ...prev, [ph.uno]: existing }));
        return;
      }
      loadMediaBlob(nodeUrl, path)
        .then(u => {
          if (!cancelled && u) {
            setPhotoThumbUrls(prev => (prev[ph.uno] === u ? prev : { ...prev, [ph.uno]: u }));
          }
        })
        .catch(() => {});
    });
    return () => { cancelled = true; };
  }, [isPhotoMode, nodeUrl, activePhotos]);

  // 載入目前畫面圖片
  useEffect(() => {
    if (!nodeUrl || totalCount === 0) return;
    const seq = ++seqRef.current;

    if (isPhotoMode) {
      const ph = activePhotos[idx];
      if (!ph) return;
      const cached = blobCacheRef.current.has(`media|${ph.imageUrl}`);
      if (!cached) setImgLoading(true);
      loadMediaBlob(nodeUrl, ph.imageUrl)
        .then(url => {
          if (seq !== seqRef.current) return;
          setImgSrc(url);
          setError(null);
        })
        .catch(err => {
          if (seq !== seqRef.current) return;
          setError(err instanceof Error ? err.message : '照片載入失敗');
        })
        .finally(() => {
          if (seq === seqRef.current) setImgLoading(false);
        });
      return;
    }

    const item = pacsImages[idx];
    if (!item) return;
    const cached = blobCacheRef.current.has(`pacs|${item.imageUrl}|1024`);
    if (!cached) setImgLoading(true);

    loadPacsSliceBlob(nodeUrl, item, 1024)
      .then(url => {
        if (seq !== seqRef.current) return;
        setImgSrc(url);
        setError(null);
      })
      .catch(err => {
        if (seq !== seqRef.current) return;
        setError(err instanceof Error ? err.message : '影像載入失敗');
      })
      .finally(() => {
        if (seq === seqRef.current) setImgLoading(false);
      });
  }, [nodeUrl, isPhotoMode, activePhotos, pacsImages, idx, totalCount]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (switchMenuOpen) setSwitchMenuOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else onClose();
      } else if (e.key === '[' || (e.shiftKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        stepSwitchTarget(-1);
      } else if (e.key === ']' || (e.shiftKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        stepSwitchTarget(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIdx(cur => Math.max(0, cur - 1));
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setIdx(cur => Math.min(Math.max(0, totalCount - 1), cur + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [totalCount, onClose, settingsOpen, switchMenuOpen, stepSwitchTarget]);

  const setZoomSafe = (next: number) => {
    const z = +clamp(next, 1, 5).toFixed(2);
    setZoom(z);
    if (z <= 1) setPan({ x: 0, y: 0 });
  };

  const applyPreset = (preset: 'std' | 'hi' | 'bright' | 'dark') => {
    if (preset === 'std') { setBri(100); setCon(100); }
    else if (preset === 'hi') { setBri(105); setCon(155); }
    else if (preset === 'bright') { setBri(135); setCon(110); }
    else if (preset === 'dark') { setBri(78); setCon(125); }
  };

  const handleOpenRaw = async () => {
    if (!nodeUrl || totalCount === 0) return;
    try {
      if (isPhotoMode) {
        const ph = activePhotos[idx];
        if (!ph) return;
        const rawPath = ph.uno ? `/api/mo/media-file?uno=${encodeURIComponent(ph.uno)}` : ph.imageUrl;
        const url = await loadMediaBlob(nodeUrl, rawPath);
        if (url) window.open(url, '_blank', 'noopener');
      } else {
        const item = pacsImages[idx];
        if (!item) return;
        const url = await loadPacsSliceBlob(nodeUrl, item, 1536);
        if (url) window.open(url, '_blank', 'noopener');
      }
    } catch {}
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      g.mode = 'pinch';
      g.startDist = Math.hypot(dx, dy) || 1;
      g.startZoom = zoomRef.current;
      g.startX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      g.startY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      g.startPanX = panRef.current.x;
      g.startPanY = panRef.current.y;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (zoomRef.current > 1.05) { setZoom(1); setPan({ x: 0, y: 0 }); }
        else { setZoom(2.5); setPan({ x: 0, y: 0 }); }
        g.mode = 'none';
        return;
      }
      lastTapRef.current = now;
      g.mode = 'pan';
      g.startX = t.clientX;
      g.startY = t.clientY;
      g.startPanX = panRef.current.x;
      g.startPanY = panRef.current.y;
      g.swipeStartX = t.clientX;
      g.swipeStartY = t.clientY;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    if (g.mode === 'pinch' && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextZoom = +clamp(g.startZoom * (dist / g.startDist), 1, 5).toFixed(2);
      setZoom(nextZoom);
      if (nextZoom <= 1) {
        setPan({ x: 0, y: 0 });
      } else {
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        setPan({ x: g.startPanX + (cx - g.startX), y: g.startPanY + (cy - g.startY) });
      }
    } else if (g.mode === 'pan' && e.touches.length === 1 && zoomRef.current > 1.02) {
      const t = e.touches[0];
      setPan({ x: g.startPanX + (t.clientX - g.startX), y: g.startPanY + (t.clientY - g.startY) });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    if (g.mode === 'pan' && zoomRef.current <= 1.02 && e.changedTouches.length === 1 && totalCount > 1) {
      const t = e.changedTouches[0];
      const dx = t.clientX - g.swipeStartX;
      const dy = t.clientY - g.swipeStartY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        setIdx(cur => clamp(cur + (dx < 0 ? 1 : -1), 0, totalCount - 1));
      }
    }
    if (e.touches.length === 0) g.mode = 'none';
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || zoomRef.current <= 1.02) return;
    e.preventDefault();
    const g = gestureRef.current;
    g.mode = 'pan';
    g.startX = e.clientX;
    g.startY = e.clientY;
    g.startPanX = panRef.current.x;
    g.startPanY = panRef.current.y;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const g = gestureRef.current;
    if (g.mode !== 'pan') return;
    setPan({ x: g.startPanX + (e.clientX - g.startX), y: g.startPanY + (e.clientY - g.startY) });
  };

  const handleMouseUp = () => { gestureRef.current.mode = 'none'; };

  const currentPhoto = isPhotoMode ? activePhotos[idx] : undefined;
  const photoMetaText = currentPhoto
    ? [currentPhoto.takenAt || currentPhoto.date, currentPhoto.categoryLabel].filter(Boolean).join(' · ')
    : '';
  const isAdjusted = isPhotoMode
    ? (zoom !== 1 || rot !== 0 || flipH || pan.x !== 0 || pan.y !== 0)
    : (zoom !== 1 || bri !== 100 || con !== 100 || rot !== 0 || flipH || invert || pan.x !== 0 || pan.y !== 0);
  const scaleX = flipH ? -zoom : zoom;
  const pacsSwitchGroup = normalizedTargets.filter(t => t.kind === 'pacs');
  const photoSwitchGroup = normalizedTargets.filter(t => t.kind === 'photo');
  const canSwitch = normalizedTargets.length > 1;

  return (
    <div
      className="fixed inset-0 z-[120] bg-[#070b11]/97 text-slate-100 flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={isPhotoMode ? '臨床照片閱覽器' : 'PACS 影像閱片器'}
    >
      {/* Top Bar — 固定單列高度 + 快捷切換檢查／相簿 */}
      <div className="h-[52px] shrink-0 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 sm:px-4 bg-[#101722] border-b border-white/10">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center shrink-0">
            {isPhotoMode ? <Camera className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
          </span>

          <div ref={switcherRef} className="relative flex items-center gap-1 min-w-0 flex-1 max-w-[440px]">
            {canSwitch && (
              <button
                type="button"
                disabled={currentSwitchIdx <= 0}
                onClick={() => stepSwitchTarget(-1)}
                title="上一筆檢查／相簿 ([)"
                aria-label="上一筆檢查或相簿"
                className="hidden sm:flex w-7 h-7 rounded-lg border border-white/12 bg-white/5 hover:bg-white/15 disabled:opacity-25 items-center justify-center shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={!canSwitch}
              onClick={() => setSwitchMenuOpen(v => !v)}
              aria-haspopup="listbox"
              aria-expanded={switchMenuOpen}
              className={`h-8 px-2.5 rounded-full text-xs sm:text-sm font-bold inline-flex items-center gap-1 min-w-0 max-w-full ${
                canSwitch
                  ? 'border border-white/15 bg-white/8 hover:bg-white/15 cursor-pointer'
                  : 'border border-transparent bg-transparent pl-0.5 cursor-default'
              }`}
            >
              <span className="truncate">{activeTarget.title}</span>
              {canSwitch && <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0" />}
            </button>
            {canSwitch && (
              <button
                type="button"
                disabled={currentSwitchIdx < 0 || currentSwitchIdx >= normalizedTargets.length - 1}
                onClick={() => stepSwitchTarget(1)}
                title="下一筆檢查／相簿 (])"
                aria-label="下一筆檢查或相簿"
                className="hidden sm:flex w-7 h-7 rounded-lg border border-white/12 bg-white/5 hover:bg-white/15 disabled:opacity-25 items-center justify-center shrink-0 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}

            {switchMenuOpen && canSwitch && (
              <div
                role="listbox"
                className="absolute left-0 top-[calc(100%+6px)] w-[min(360px,88vw)] max-h-[62vh] overflow-y-auto z-30 rounded-2xl bg-[#141d2b] border border-white/15 shadow-2xl p-1.5"
              >
                {pacsSwitchGroup.length > 0 && (
                  <>
                    <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      影像檢查（PACS）
                    </div>
                    {pacsSwitchGroup.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => switchToTarget(t)}
                        className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          t.id === activeTarget.id
                            ? 'bg-teal-500/20 text-teal-200 font-bold'
                            : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{t.title}</span>
                        {t.subtitle && <span className="text-[10px] font-mono text-slate-400 shrink-0">{t.subtitle}</span>}
                      </button>
                    ))}
                  </>
                )}
                {photoSwitchGroup.length > 0 && (
                  <>
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      臨床照片（MO23）
                    </div>
                    {photoSwitchGroup.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => switchToTarget(t)}
                        className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          t.id === activeTarget.id
                            ? 'bg-teal-500/20 text-teal-200 font-bold'
                            : 'text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{t.title}</span>
                        {t.subtitle && <span className="text-[10px] font-mono text-slate-400 shrink-0">{t.subtitle}</span>}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          {photoMetaText && (
            <span className="hidden md:inline-flex px-2.5 py-0.5 rounded-full bg-white/8 text-[11px] text-slate-300 truncate max-w-[220px]">
              {photoMetaText}
            </span>
          )}

          <span className="px-2 py-0.5 rounded-full bg-white/8 text-[11px] font-mono text-slate-300 tabular-nums shrink-0 min-w-[48px] text-center">
            {totalCount > 0 ? `${idx + 1} / ${totalCount}` : '—'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={totalCount === 0}
            onClick={handleOpenRaw}
            className="h-8 px-2.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-30 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
            title="新分頁開啟高解析原圖"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">原圖</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-2.5 rounded-lg border border-white/15 bg-white/10 hover:bg-rose-500/30 hover:border-rose-400/40 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
            title="關閉 (Esc)"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">關閉</span>
          </button>
        </div>
      </div>

      {/* 手機版照片拍攝時間＋來源條 */}
      {isPhotoMode && photoMetaText && (
        <div className="md:hidden shrink-0 px-3 py-1 bg-[#0c121b] border-b border-white/10 text-[11px] text-slate-300 font-mono truncate">
          {photoMetaText}
        </div>
      )}

      {/* Series 切換列（PACS 多序列時顯示） */}
      {!isPhotoMode && series.length > 1 && (
        <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto px-3 sm:px-4 py-1.5 bg-[#0c121b] border-b border-white/10">
          {series.map(s => (
            <button
              key={s.id}
              type="button"
              onClick={() => { setImgSrc(null); setImgLoading(true); setActiveSeriesId(s.id); setIdx(0); }}
              className={`h-7 px-2.5 rounded-full text-xs font-semibold shrink-0 border inline-flex items-center gap-1.5 cursor-pointer ${
                activeSeriesId === s.id
                  ? 'border-teal-400 bg-teal-500/25 text-white'
                  : 'border-white/12 bg-white/5 text-slate-400 hover:bg-white/12 hover:text-slate-200'
              }`}
            >
              <span>{s.label}</span>
              <span className="text-[10px] font-mono opacity-75 tabular-nums">{s.count}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => { setActiveSeriesId('ALL'); setIdx(0); }}
            className={`h-7 px-2.5 rounded-full text-xs font-semibold shrink-0 border inline-flex items-center gap-1.5 cursor-pointer ${
              activeSeriesId === 'ALL'
                ? 'border-teal-400 bg-teal-500/25 text-white'
                : 'border-white/12 bg-white/5 text-slate-400 hover:bg-white/12 hover:text-slate-200'
            }`}
          >
            <span>全部</span>
            <span className="text-[10px] font-mono opacity-75 tabular-nums">{allImages.length}</span>
          </button>
        </div>
      )}

      {/* Stage */}
      <div
        className={`flex-1 relative overflow-hidden flex items-center justify-center touch-none ${
          zoom > 1.02 ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={() => {
          if (zoom > 1.05) { setZoom(1); setPan({ x: 0, y: 0 }); }
          else { setZoom(2.5); setPan({ x: 0, y: 0 }); }
        }}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            setZoomSafe(zoomRef.current + (e.deltaY < 0 ? 0.25 : -0.25));
            return;
          }
          if (totalCount <= 1) return;
          e.preventDefault();
          setIdx(cur => clamp(cur + (e.deltaY > 0 ? 1 : -1), 0, totalCount - 1));
        }}
      >
        {(loading || imgLoading) && (
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#101722]/90 border border-white/15 text-xs font-bold text-slate-200 backdrop-blur-md pointer-events-none">
            <Loader2 className="w-4 h-4 animate-spin text-teal-400" />
            {loading ? '查詢中…' : (isPhotoMode ? '照片載入中…' : '影像載入中…')}
          </div>
        )}
        {!loading && error && (
          <div className="text-sm text-slate-300 text-center px-6">{error}</div>
        )}
        {imgSrc && !error && (
          <img
            src={imgSrc}
            alt={activeTarget.title}
            draggable={false}
            className="max-w-full max-h-full object-contain pointer-events-none will-change-transform"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) rotate(${rot}deg) scale(${scaleX}, ${zoom})`,
              filter: isPhotoMode
                ? undefined
                : `brightness(${bri}%) contrast(${con}%)${invert ? ' invert(1)' : ''}`,
            }}
          />
        )}

        <button
          type="button"
          disabled={totalCount <= 1 || idx <= 0}
          onPointerDown={startHold(-1)}
          onContextMenu={(e) => e.preventDefault()}
          className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-14 rounded-xl border border-white/15 bg-[#101722]/75 hover:bg-teal-600/80 disabled:opacity-20 disabled:pointer-events-none items-center justify-center cursor-pointer"
          aria-label="上一張（長按快轉）"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <button
          type="button"
          disabled={totalCount <= 1 || idx >= totalCount - 1}
          onPointerDown={startHold(1)}
          onContextMenu={(e) => e.preventDefault()}
          className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-14 rounded-xl border border-white/15 bg-[#101722]/75 hover:bg-teal-600/80 disabled:opacity-20 disabled:pointer-events-none items-center justify-center cursor-pointer"
          aria-label="下一張（長按快轉）"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>

      {/* Bottom Dock */}
      <div className="shrink-0 relative px-3 sm:px-4 pt-2.5 pb-3 bg-[#101722] border-t border-white/10 flex flex-col gap-2">
        {settingsOpen && (
          <div className="absolute right-3.5 bottom-[calc(100%+10px)] w-[min(350px,calc(100vw-28px))] p-3 rounded-2xl bg-[#101722]/97 border border-white/15 shadow-2xl backdrop-blur-md flex flex-col gap-2 z-20">
            <div className="flex items-center justify-between text-xs font-bold text-slate-300 pb-1.5 border-b border-white/10">
              <span>{isPhotoMode ? '照片檢視調整' : '影像調整'}</span>
              <button
                type="button"
                onClick={resetView}
                disabled={!isAdjusted}
                className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  isAdjusted
                    ? 'border-teal-400/50 bg-teal-500/20 text-teal-200 hover:bg-teal-500/30'
                    : 'border-white/10 bg-white/[0.03] text-slate-500 cursor-default'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                重設
              </button>
            </div>

            {/* 大小：拉條 + - / + */}
            <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-white/[0.04] border border-white/10">
              <ZoomIn className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="text-[11px] text-slate-400 shrink-0">大小</span>
              <button
                type="button"
                onClick={() => setZoomSafe(zoom - 0.25)}
                disabled={zoom <= 1}
                className="w-6 h-6 rounded-md bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
                title="縮小"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={100}
                max={500}
                step={10}
                value={Math.round(zoom * 100)}
                onChange={(e) => setZoomSafe(Number(e.target.value) / 100)}
                className="flex-1 min-w-0 accent-teal-400 cursor-pointer"
                aria-label="縮放大小"
              />
              <button
                type="button"
                onClick={() => setZoomSafe(zoom + 0.25)}
                disabled={zoom >= 5}
                className="w-6 h-6 rounded-md bg-white/8 hover:bg-white/15 disabled:opacity-30 flex items-center justify-center shrink-0 cursor-pointer"
                title="放大"
              >
                <Plus className="w-3 h-3" />
              </button>
              <span className="w-10 text-right text-[11px] font-mono tabular-nums text-slate-200 shrink-0">
                {Math.round(zoom * 100)}%
              </span>
            </div>

            {/* DICOM 專用亮度 / 對比 / 反相 / 窗寬預設（照片模式隱藏） */}
            {!isPhotoMode && (
              <>
                <div className="flex items-center gap-2 h-9 px-2.5 rounded-lg bg-white/[0.04] border border-white/10">
                  <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="text-[11px] text-slate-400 shrink-0">亮度</span>
                  <input
                    type="range"
                    min={40}
                    max={200}
                    value={bri}
                    onChange={(e) => setBri(Number(e.target.value))}
                    className="flex-1 min-w-0 accent-amber-400 cursor-pointer"
                    aria-label="亮度"
                  />
                  <span className="w-10 text-right text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                    {bri}%
                  </span>
                </div>

                <div className="flex items-center gap-2 h-9 px-2.5 rounded-lg bg-white/[0.04] border border-white/10">
                  <Contrast className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                  <span className="text-[11px] text-slate-400 shrink-0">對比</span>
                  <input
                    type="range"
                    min={40}
                    max={220}
                    value={con}
                    onChange={(e) => setCon(Number(e.target.value))}
                    className="flex-1 min-w-0 accent-sky-400 cursor-pointer"
                    aria-label="對比"
                  />
                  <span className="w-10 text-right text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                    {con}%
                  </span>
                </div>
              </>
            )}

            {/* 旋轉 / 翻轉（PACS 再多反相） */}
            <div className={`grid gap-1.5 ${isPhotoMode ? 'grid-cols-3' : 'grid-cols-4'}`}>
              <button
                type="button"
                onClick={() => setRot(r => (r - 90 + 360) % 360)}
                className="h-8 rounded-lg border border-white/12 bg-white/5 hover:bg-white/15 text-[11px] font-bold text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                title="左轉 90°"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                左轉
              </button>
              <button
                type="button"
                onClick={() => setRot(r => (r + 90) % 360)}
                className="h-8 rounded-lg border border-white/12 bg-white/5 hover:bg-white/15 text-[11px] font-bold text-slate-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                title="右轉 90°"
              >
                <RotateCw className="w-3.5 h-3.5" />
                右轉
              </button>
              <button
                type="button"
                onClick={() => setFlipH(v => !v)}
                className={`h-8 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  flipH
                    ? 'border-teal-400/50 bg-teal-500/25 text-teal-200'
                    : 'border-white/12 bg-white/5 hover:bg-white/15 text-slate-200'
                }`}
                title="水平翻轉"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                翻轉
              </button>
              {!isPhotoMode && (
                <button
                  type="button"
                  onClick={() => setInvert(v => !v)}
                  className={`h-8 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    invert
                      ? 'border-teal-400/50 bg-teal-500/25 text-teal-200'
                      : 'border-white/12 bg-white/5 hover:bg-white/15 text-slate-200'
                  }`}
                  title="反相"
                >
                  <Contrast className="w-3.5 h-3.5" />
                  反相
                </button>
              )}
            </div>

            {!isPhotoMode && (
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  ['std', '標準'],
                  ['hi', '高對比'],
                  ['bright', '偏亮'],
                  ['dark', '偏暗'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className="h-7 rounded-lg border border-white/12 bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-slate-300 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 極簡切片拉條列 + 設定齒輪 */}
        <div className="flex items-center gap-2 h-8">
          <button
            type="button"
            disabled={totalCount <= 1 || idx <= 0}
            onPointerDown={startHold(-1)}
            onContextMenu={(e) => e.preventDefault()}
            className="w-8 h-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-25 flex items-center justify-center shrink-0 cursor-pointer"
            title="上一張（長按快轉）"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalCount - 1)}
            value={idx}
            disabled={totalCount <= 1}
            onChange={(e) => setIdx(Number(e.target.value))}
            className="flex-1 accent-teal-400 cursor-pointer disabled:opacity-30"
            aria-label={isPhotoMode ? '照片位置' : '切片位置'}
          />
          <button
            type="button"
            disabled={totalCount <= 1 || idx >= totalCount - 1}
            onPointerDown={startHold(1)}
            onContextMenu={(e) => e.preventDefault()}
            className="w-8 h-8 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-25 flex items-center justify-center shrink-0 cursor-pointer"
            title="下一張（長按快轉）"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(v => !v)}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${
              settingsOpen || isAdjusted
                ? 'border-teal-400/50 bg-teal-500/25 text-teal-200'
                : 'border-white/15 bg-white/5 hover:bg-white/15 text-slate-200'
            }`}
            title="影像調整"
            aria-expanded={settingsOpen}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

        {/* 膠片縮圖列（照片模式顯示縮圖，PACS 模式顯示頁碼） */}
        {totalCount > 1 && totalCount <= 40 && (
          <div className="flex gap-1.5 overflow-x-auto h-9 items-center">
            {isPhotoMode
              ? activePhotos.map((ph, k) => (
                  <button
                    key={ph.uno}
                    type="button"
                    onClick={() => setIdx(k)}
                    title={`${ph.takenAt || ph.date} ${ph.categoryLabel}`}
                    className={`w-11 h-8 rounded-md shrink-0 overflow-hidden border cursor-pointer bg-white/5 flex items-center justify-center ${
                      k === idx
                        ? 'border-teal-400 ring-1 ring-teal-400/60'
                        : 'border-white/15 opacity-70 hover:opacity-100'
                    }`}
                  >
                    {photoThumbUrls[ph.uno] ? (
                      <img src={photoThumbUrls[ph.uno]} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] font-mono text-slate-400">{k + 1}</span>
                    )}
                  </button>
                ))
              : pacsImages.map((im, k) => (
                  <button
                    key={im.sopInstanceUid}
                    type="button"
                    onClick={() => setIdx(k)}
                    className={`w-9 h-7 rounded-md shrink-0 text-xs font-mono tabular-nums border cursor-pointer ${
                      k === idx
                        ? 'border-teal-400 bg-teal-500/25 text-white font-bold'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/15'
                    }`}
                  >
                    {k + 1}
                  </button>
                ))}
          </div>
        )}
      </div>
    </div>
  );
}
