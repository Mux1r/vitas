import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import * as anim from '../motion';

/** 科別代號、員工代碼：放在名稱前面的小膠囊（同 Synaphis） */
export const CodePill = ({ code, on = false }: { code: string; on?: boolean }) => (
  <span className={`shrink-0 min-w-11 px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold leading-tight text-center ${on ? 'bg-[var(--main)] text-white' : 'bg-natural-300/40 text-natural-700'}`}>{code}</span>
);

interface Props<T extends string> {
  label: string; // 給螢幕閱讀器
  value: T;
  options: readonly { value: T; label: string; code?: string }[]; // code：名稱前面的小膠囊
  onChange: (value: T) => void;
  className?: string;
}

/** 下拉選單，取代系統內建的 select。選單掛在 body 上，才不會被彈窗的捲動範圍切掉；下面放不下就往上開 */
export default function Select<T extends string>({ label, value, options, onChange, className = '' }: Props<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null); // null＝關著

  const open = () => {
    const r = trigger.current!.getBoundingClientRect(), gap = 6, edge = 12;
    const below = innerHeight - r.bottom, up = below < Math.min(options.length * 40 + 24, 260) && r.top > below;
    setPlace({
      left: r.left, minWidth: r.width, maxWidth: innerWidth - r.left - edge,
      maxHeight: Math.min((up ? r.top : below) - gap - edge, 360),
      ...(up ? { bottom: innerHeight - r.top + gap } : { top: r.bottom + gap }),
    });
  };
  const close = () => { setPlace(null); trigger.current?.focus({ preventScroll: true }); };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (step) {
      e.preventDefault();
      const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
      items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus();
    }
  };
  const isOpen = !!place;
  const current = options.find(o => o.value === value);
  useEffect(() => { // 轉向或鍵盤收起後位置就不對了，直接關掉
    if (!isOpen) return;
    const hide = () => setPlace(null);
    addEventListener('resize', hide);
    return () => removeEventListener('resize', hide);
  }, [isOpen]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={open}
        className={`flex items-center gap-2 field border rounded-xl text-left ${className}`}
      >
        {current?.code && <CodePill code={current.code} />}
        <span className="flex-1 min-w-0 truncate">{current?.label ?? label}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-natural-400" />
      </button>
      {createPortal(
        <AnimatePresence>
          {place && (
            <div className="fixed inset-0 z-[200]" onClick={e => { e.stopPropagation(); close(); }} onKeyDown={onKeyDown}>
              <motion.div {...('bottom' in place ? anim.menuUp : anim.menu)} role="listbox" aria-label={label} style={place} className="absolute p-1.5 overflow-y-auto overscroll-contain no-scrollbar glass [--tone:var(--sheet)] rounded-[22px]">
                {options.map(o => {
                  const on = o.value === value;
                  return (
                    <button
                      key={o.value}
                      ref={on ? el => el?.focus() : undefined}
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => onChange(o.value)}
                      className={`w-full flex items-center gap-2.5 px-3 h-10 rounded-full text-[13px] font-bold text-left outline-hidden hover:bg-natural-50 focus-visible:bg-natural-50 ${on ? 'text-natural-900' : 'text-natural-500'}`}
                    >
                      {o.code && <CodePill code={o.code} on={on} />}
                      <span className="flex-1 min-w-0 truncate">{o.label}</span>
                      {on && <Check className="w-3.5 h-3.5 shrink-0 text-main-600" />}
                    </button>
                  );
                })}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
