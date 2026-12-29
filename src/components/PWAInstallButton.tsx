import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'flex h-10 w-10 items-center justify-center rounded-xl border border-[#1E283A] bg-[#111620] text-[#2E8BFF] transition-colors hover:border-[#2E8BFF]/60 focus-visible:outline-2 focus-visible:outline-[#2E8BFF]'
            : 'inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-[#233046] bg-[#111620] px-3.5 py-2 text-xs font-semibold text-[#F3EDE0] transition-colors hover:border-[#2E8BFF]/60 focus-visible:outline-2 focus-visible:outline-[#2E8BFF]'
        }
        title="Install Gavalter AI app"
        aria-label="Install Gavalter AI app"
      >
        <Download className="h-4 w-4" />
        {!compact && <span>Install App</span>}
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060A]/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="bento-card w-full max-w-sm p-6 text-[#F3EDE0]">
            <div className="flex items-start justify-between gap-4">
              <h3 id="ios-install-title" className="text-lg font-bold">
                Install Gavalter AI
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#9AA5B8] hover:bg-[#161D2B]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#9AA5B8]">
              To add Gavalter AI to your iPhone or iPad home screen:
            </p>
            <ol className="mt-3 space-y-2 text-sm text-[#F3EDE0]">
              <li className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#2E8BFF]">1.</span>
                <span>Tap the</span>
                <Share className="inline h-4 w-4 text-[#2E8BFF]" />
                <strong>Share</strong>
                <span>button in Safari.</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#2E8BFF]">2.</span>
                <span>Choose <strong>Add to Home Screen</strong>.</span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#2E8BFF] py-2.5 text-sm font-semibold text-[#07101E] transition-colors hover:bg-[#4C9DFF]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
