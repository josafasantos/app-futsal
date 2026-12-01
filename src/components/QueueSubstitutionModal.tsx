import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';

export function QueueSubstitutionModal({ playerId, onClose }: { playerId: string; onClose: () => void }) {
  const { state, substitutePlayer } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const [incomingId, setIncomingId] = useState('');
  const match = state.currentMatch;
  const onCourt = match && (match.teamA.playerIds.includes(playerId) || match.teamB.playerIds.includes(playerId));
  const canSubmit = onCourt && state.queue.includes(incomingId);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="substitute-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-5 text-slate-100 backdrop:bg-black/75">
      <h2 id="substitute-title" className="font-bold text-white">Substituir jogador</h2>
      <p className="mt-2 text-sm text-slate-300">{state.players[playerId]?.name || playerId} volta para a fila.</p>
      <form className="mt-4 space-y-4" onSubmit={event => {
        event.preventDefault();
        if (!canSubmit) return;
        substitutePlayer(playerId, incomingId);
        onClose();
      }}>
        <label className="block text-sm">
          Quem entra da fila?
          <select autoFocus required value={state.queue.includes(incomingId) ? incomingId : ''}
            onChange={event => setIncomingId(event.target.value)}
            className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-white">
            <option value="">{state.queue.length ? 'Selecione um jogador' : 'Fila vazia'}</option>
            {state.queue.map((id, index) => <option key={id} value={id}>{index + 1}. {state.players[id]?.name || id}</option>)}
          </select>
        </label>
        {!onCourt && <p role="status" className="text-sm text-amber-300">Este jogador já saiu da quadra.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm">Cancelar</button>
          <button type="submit" disabled={!canSubmit} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Confirmar troca</button>
        </div>
      </form>
    </dialog>
  );
}
