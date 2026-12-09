import React, { useState } from 'react';
import { Lock, LogIn } from 'lucide-react';
import { signInMember } from '../auth';
import { InstallAppButton } from './InstallAppButton';
import { PasswordPromptModal } from './PasswordPromptModal';

interface GroupAccessGateProps {
  onEnterTestMode: () => void;
}

export const GroupAccessGate: React.FC<GroupAccessGateProps> = ({ onEnterTestMode }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showTestPrompt, setShowTestPrompt] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      await signInMember(password);
      setError('');
      setPassword('');
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(
        code === 'auth/network-request-failed' || code === 'unavailable'
          ? 'Sem conexão. Conecte-se à internet para validar o código da pelada.'
          : code === 'auth/too-many-requests'
            ? 'Muitas tentativas. Aguarde alguns instantes e tente novamente.'
            : code === 'auth/firebase-app-check-token-is-invalid'
              ? 'Falha na verificação de segurança (App Check). Recarregue a página e tente novamente.'
              : code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found'
                ? 'O acesso do grupo precisa ser configurado no Firebase.'
                : code === 'permission-denied'
                  ? 'Sem permissão nas regras de segurança do servidor. Recarregue a página ou tente novamente.'
                  : 'Código incorreto ou sem permissão para este grupo.'
      );
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center px-4 py-8">
      <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 flex items-center justify-center shadow-lg shadow-emerald-950/40 text-xl">
              ⚽
            </div>
            <div>
              <h1 className="font-bold text-white text-base">Na Quadra — Futsal</h1>
              <p className="text-xs text-slate-400">Acesso restrito ao grupo</p>
            </div>
          </div>
          <InstallAppButton />
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="flex items-start gap-2.5 text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            <Lock size={15} className="text-emerald-400 shrink-0 mt-0.5" />
            <span>Informe o código da pelada para acompanhar placar, fila e presenças. Fica salvo neste aparelho.</span>
          </div>

          <div>
            <label htmlFor="group-access-code" className="block text-xs font-medium text-slate-300 mb-1.5">
              Código da Pelada
            </label>
            <input
              id="group-access-code"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              placeholder="Digite o código..."
              value={password}
              onChange={e => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              className={`w-full px-3.5 py-2.5 bg-slate-950 border rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none transition-colors ${
                error ? 'border-rose-500 focus:border-rose-500' : 'border-slate-800 focus:border-emerald-500'
              }`}
            />
            {error && <p className="text-xs text-rose-400 mt-1.5 font-medium">{error}</p>}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-emerald-950/40"
          >
            <LogIn size={16} />
            <span>{loading ? 'Entrando...' : 'Entrar na Pelada'}</span>
          </button>
        </form>

        <div className="px-6 py-3.5 bg-slate-950/60 border-t border-slate-800 flex justify-center">
          <button
            type="button"
            onClick={() => setShowTestPrompt(true)}
            className="text-xs text-amber-300 hover:text-amber-200 underline"
          >
            Entrar no modo de teste
          </button>
        </div>
      </div>

      {showTestPrompt && (
        <PasswordPromptModal
          testAccess
          title="Entrar no modo de teste"
          description="Digite a senha de teste para abrir um dia com jogadores de demonstração. Os resultados ficam apenas nesta aba."
          onSuccess={() => {
            setShowTestPrompt(false);
            onEnterTestMode();
          }}
          onClose={() => setShowTestPrompt(false)}
        />
      )}
    </div>
  );
};
