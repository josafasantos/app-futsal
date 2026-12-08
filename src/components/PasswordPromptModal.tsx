import React, { useState, useEffect, useRef } from 'react';
import { Lock, X, Check } from 'lucide-react';
import { acceptsTestPassword } from '../data/testSession';

interface PasswordPromptModalProps {
  title?: string;
  description?: string;
  testAccess?: boolean;
  onSuccess: () => void;
  onClose: () => void;
}

import { unlockAdmin } from '../auth';
export { isSessionUnlocked } from '../auth';

export const PasswordPromptModal: React.FC<PasswordPromptModalProps> = ({
  title = 'Acesso Restrito',
  description = 'Informe a senha para continuar:',
  testAccess = false,
  onSuccess,
  onClose
}) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialogRef.current;
    element?.showModal?.();
    return () => element?.close?.();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);

    try {
      if (testAccess) {
        if (!await acceptsTestPassword(password)) {
          setError('Senha de teste incorreta.');
          setPassword('');
          return;
        }
      } else await unlockAdmin(password);
      setError('');
      onSuccess();
    } catch (error) {
      const code = (error as { code?: string }).code;
      setError(code === 'auth/network-request-failed' ? 'Sem conexão. Reconecte para validar a senha.'
        : code === 'auth/too-many-requests' ? 'Muitas tentativas. Aguarde e tente novamente.'
        : code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found'
        ? 'O acesso de administrador precisa ser configurado no Firebase.'
        : 'Senha incorreta ou administrador não autorizado.');
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="password-prompt-title"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock size={18} className="text-emerald-400" />
            <h2 id="password-prompt-title" className="font-bold text-white text-base">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-300">{description}</p>

          <div>
            <input
              type="password"
              aria-label={testAccess ? 'Senha de teste' : 'Senha de administrador'}
              autoComplete={testAccess ? 'off' : 'current-password'}
              required
              placeholder="Digite a senha..."
              value={password}
              onChange={e => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              autoFocus
              className={`w-full px-3.5 py-2.5 bg-slate-950 border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none transition-colors ${
                error
                  ? 'border-rose-500 focus:border-rose-500'
                  : 'border-slate-800 focus:border-emerald-500'
              }`}
            />
            {error && (
              <p className="text-xs text-rose-400 mt-1.5 font-medium">
                {error}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-slate-400 hover:text-white text-xs font-medium transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Check size={14} />
              <span>{loading ? 'Verificando...' : 'Confirmar'}</span>
            </button>
          </div>
        </form>
    </dialog>
  );
};
