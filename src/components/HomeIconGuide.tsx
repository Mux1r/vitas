import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { homeIconLink, type IconStyle, type InstallPlatform } from '../homeIcon';
import { motion } from 'motion/react';
import * as anim from '../motion';

interface Props {
  platform: InstallPlatform;
  iconStyle: IconStyle;
  iconSrc: string;
  onClose: () => void;
}

// 圖示在安裝時就固定了，系統不允許網頁自己換，只能引導使用者重新安裝。
export default function HomeIconGuide({ platform, iconStyle, iconSrc, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const link = homeIconLink(window.location.href, iconStyle);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 複製被擋時，連結就顯示在旁邊，可以長按自己選取
    }
  };

  const steps: ReactNode[] =
    platform === 'ios'
      ? [
          '點下方「複製專用連結」，用 Safari 開啟',
          '點「分享」→「加入主畫面」，登入確認後再刪舊圖示',
        ]
      : [
          platform === 'windows'
            ? '在開始選單對 Vitas 按右鍵 →「解除安裝」（勿勾清除資料）'
            : '長按主畫面上的 Vitas →「解除安裝」（勿勾清除資料）',
          '點下方「複製專用連結」用瀏覽器開啟，進設定點「安裝 App」',
        ];

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[calc(env(safe-area-inset-top)+7vh)]" role="dialog" aria-modal="true" aria-labelledby="home-icon-title">
      <motion.div {...anim.scrim} className="absolute inset-0 scrim" onClick={onClose} />
      <motion.div {...anim.modal} className="glass-modal relative w-full max-w-md max-h-[86vh] overflow-y-auto rounded-3xl p-5 space-y-4 text-natural-900">
        <div className="flex items-center gap-3">
          <img src={iconSrc} alt="" className="w-14 h-14 rounded-[22%] shadow-sm shrink-0" />
          <div>
            <h3 id="home-icon-title" className="text-base font-bold">{platform === 'windows' ? '更換 App 圖示' : '更換主畫面圖示'}</h3>
            {platform === 'windows' && <p className="text-xs mt-0.5 text-natural-500">視窗上方有更新提示的話，按更新就好。</p>}
          </div>
        </div>
        <ol className="space-y-3 text-sm leading-relaxed">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold bg-natural-50 text-natural-700">{i + 1}</span>
              <div className="flex-1 min-w-0">{step}</div>
            </li>
          ))}
        </ol>
        <div className="break-all select-all rounded-xl px-3 py-2 text-[11px] bg-natural-50 text-natural-600">{link}</div>
        {platform === 'ios' && (
          <p className="text-xs leading-relaxed text-natural-500">院內連線的科別、醫師和 AI 診斷整理不會帶過去。</p>
        )}
        <div className="space-y-2">
          <button type="button" onClick={copy} className="w-full h-10 rounded-full flex items-center justify-center gap-1.5 btn-main cursor-pointer">
            {copied ? <Check className="draw w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="text-xs font-bold" aria-live="polite">{copied ? '已複製連結' : '複製專用連結'}</span>
          </button>
          <button type="button" onClick={onClose} className="w-full h-9 rounded-full text-natural-600 opacity-80 cursor-pointer">
            <span className="text-xs font-bold">關閉</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
