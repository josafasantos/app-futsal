import React, { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return window.matchMedia('(display-mode: standalone)').matches || iosStandalone;
}

export const InstallAppButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(checkIsStandalone);
  const [showInstructions, setShowInstructions] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setIsStandalone(checkIsStandalone());

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setShowInstructions(false);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener('change', handleDisplayModeChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, []);

  useEffect(() => {
    const element = dialogRef.current;
    if (!showInstructions) return;
    element?.showModal?.();
    return () => element?.close?.();
  }, [showInstructions]);

  if (isStandalone) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } else {
      setShowInstructions(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className="bg-emerald-950/80 hover:bg-emerald-900/90 border border-emerald-700/70 text-emerald-300 font-semibold text-xs min-h-9 px-2 sm:px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
        title="Instalar como aplicativo no celular ou computador"
      >
        <Download size={13} />
        <span className="hidden sm:inline">Instalar App</span>
      </button>

      {showInstructions && (
        <dialog
          ref={dialogRef}
          aria-labelledby="install-app-title"
          onCancel={e => { e.preventDefault(); setShowInstructions(false); }}
          onClick={e => { if (e.target === e.currentTarget) setShowInstructions(false); }}
          className="m-auto w-[calc(100%-2rem)] max-w-sm overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Download size={18} className="text-emerald-400" />
              <h2 id="install-app-title" className="font-bold text-white text-base">Instalar aplicativo</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              aria-label="Fechar"
              className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors"
            >
              <X size={18} />
            </button>
          </div>
          <div className="p-5 space-y-3 text-xs sm:text-sm text-slate-300 leading-relaxed">
            <p><strong className="text-white">Android (Chrome):</strong> abra o menu (⋮) no navegador e toque em <span className="text-emerald-300 font-medium">"Instalar aplicativo"</span> ou <span className="text-emerald-300 font-medium">"Adicionar à tela inicial"</span>.</p>
            <p><strong className="text-white">iPhone / iPad (Safari):</strong> toque no ícone <span className="text-emerald-300 font-medium">Compartilhar (⎋)</span> e selecione <span className="text-emerald-300 font-medium">"Adicionar à Tela de Início"</span>.</p>
            <p><strong className="text-white">Computador (Chrome/Edge):</strong> clique no ícone de instalação na barra de endereço.</p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
              >
                Entendi
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
};
