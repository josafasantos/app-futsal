import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getCourtSides, planNextMatch, requiresPenaltyDecision } from '../utils/domain';

const teams = [
  { color: 'blue', name: 'Time Azul', text: 'text-blue-300', border: 'border-blue-900/70' },
  { color: 'red', name: 'Time Vermelho', text: 'text-rose-300', border: 'border-rose-900/70' }
] as const;

export function MatchResultModal({ onClose }: { onClose: () => void }) {
  const { state, checkPreviousMatchOnDay, confirmMatchResult } = useApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const checkPreviousMatchRef = useRef(checkPreviousMatchOnDay);
  const [penaltyWinner, setPenaltyWinner] = useState<'A' | 'B'>();
  const [draft, setDraft] = useState<{ planKey: string; blue: string[]; red: string[] }>();
  const match = state.currentMatch;
  checkPreviousMatchRef.current = checkPreviousMatchOnDay;

  const needsPreviousMatchCheck = Boolean(match && match.isFirstMatch === undefined &&
    match.teamA.score === match.teamB.score && match.teamA.consecutiveMatches === 0 && match.teamB.consecutiveMatches === 0);
  const [previousMatchExists, setPreviousMatchExists] = useState<boolean | null>(null);
  const [previousMatchCheckAttempt, setPreviousMatchCheckAttempt] = useState(0);
  const [checkFailed, setCheckFailed] = useState(false);
  useEffect(() => {
    if (!needsPreviousMatchCheck) return;
    const retry = () => setPreviousMatchCheckAttempt(value => value + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [needsPreviousMatchCheck]);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!needsPreviousMatchCheck) {
      setPreviousMatchExists(null);
      return;
    }
    let active = true;
    setPreviousMatchExists(null);
    setCheckFailed(false);
    void checkPreviousMatchRef.current().then(result => {
      if (active) {
        setPreviousMatchExists(result);
        setCheckFailed(result === null);
      }
    }, () => {
      if (active) setCheckFailed(true);
    });
    return () => { active = false; };
  }, [match?.id, needsPreviousMatchCheck, previousMatchCheckAttempt]);

  if (!match) return null;
  const penaltyRequired = requiresPenaltyDecision(state, previousMatchExists ?? undefined);
  const waitingForHistory = needsPreviousMatchCheck && previousMatchExists === null;
  const plan = !waitingForHistory && (!penaltyRequired || penaltyWinner)
    ? planNextMatch(state, penaltyWinner, needsPreviousMatchCheck ? previousMatchExists ?? undefined : undefined)
    : null;
  const planKey = JSON.stringify(plan);
  const lineups = plan && (draft?.planKey === planKey ? draft : { blue: plan.blue.playerIds, red: plan.red.playerIds });
  const sides = getCourtSides(match);
  const blueScore = (sides.blue === 'A' ? match.teamA : match.teamB).score;
  const redScore = (sides.red === 'A' ? match.teamA : match.teamB).score;

  const changePlayer = (color: 'blue' | 'red', index: number, playerId: string) => {
    if (!lineups) return;
    const next = { planKey, blue: [...lineups.blue], red: [...lineups.red] };
    const outgoing = next[color][index];
    for (const team of teams) {
      const previousIndex = next[team.color].indexOf(playerId);
      if (previousIndex >= 0) next[team.color][previousIndex] = outgoing;
    }
    next[color][index] = playerId;
    setDraft(next);
  };

  return (
    <dialog ref={dialog} aria-labelledby="match-result-title"
      className="m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="flex max-h-[90dvh] flex-col" onSubmit={event => {
        event.preventDefault();
        if (!plan || !lineups) return;
        confirmMatchResult(penaltyRequired ? penaltyWinner : undefined,
          { plan, blue: lineups.blue, red: lineups.red }, needsPreviousMatchCheck ? previousMatchExists ?? undefined : undefined);
        onClose();
      }}>
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 px-4 py-2.5">
          <h2 id="match-result-title" className="text-base font-bold text-white">Finalizar partida</h2>
          <button type="button" autoFocus onClick={onClose} aria-label="Fechar" className="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 space-y-3 overflow-y-auto px-3 py-3 sm:px-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-2 text-center text-xs font-semibold sm:text-sm" aria-label="Placar final">
            <span className={teams[0].text}>Time Azul <strong className="ml-1 text-base">{blueScore}</strong></span>
            <span className={teams[1].text}>Time Vermelho <strong className="ml-1 text-base">{redScore}</strong></span>
          </div>

          {waitingForHistory ? (
            <p role="status" className="text-xs text-slate-400">{checkFailed
              ? <>Não foi possível conferir as partidas do dia. <button type="button" className="underline" onClick={() => setPreviousMatchCheckAttempt(value => value + 1)}>Tentar de novo</button></>
              : 'Conferindo as partidas do dia…'}</p>
          ) : penaltyRequired ? (
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="mb-2 text-sm font-semibold text-amber-300">Quem venceu nos pênaltis?</legend>
              {teams.map(team => (
                <label key={team.color} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-2 text-xs font-semibold ${team.border} ${team.text}`}>
                  <input type="radio" name="penalty-winner" value={sides[team.color]}
                    checked={penaltyWinner === sides[team.color]} onChange={() => setPenaltyWinner(sides[team.color])} />
                  {team.name}
                </label>
              ))}
            </fieldset>
          ) : blueScore === redScore && (
            <p className="text-xs font-medium text-amber-300">Empate. Quem completou dois jogos consecutivos sai.</p>
          )}

          {plan && lineups && (
            <section aria-labelledby="next-match-title" className="space-y-2">
              <h3 id="next-match-title" className="text-sm font-bold text-white">Próxima escalação</h3>
              {draft && draft.planKey !== planKey && (
                <p role="status" className="text-xs text-amber-300">O placar, a fila ou a escalação mudou. Confira a nova sugestão.</p>
              )}
              <p className="text-xs text-slate-400">Toque em um nome para trocar com alguém da fila ou da escalação.</p>
              <div className="grid grid-cols-2 items-start gap-2">
                {teams.map(team => (
                  <section key={team.color} aria-label={team.name} className={`min-w-0 space-y-1.5 rounded-xl border bg-slate-950/70 p-2 ${team.border}`}>
                    <h4 className={`text-xs font-bold ${team.text}`}>{team.name}</h4>
                    <p className="text-[11px] text-slate-400">{plan[team.color].stays ? 'Permanece' : 'Entra da fila'}</p>
                    {lineups[team.color].map((id, index) => (
                      <select key={index} value={id} onChange={event => changePlayer(team.color, index, event.target.value)}
                        aria-label={`${team.name}, jogador ${index + 1}`}
                        className="block min-h-8 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-800 px-1 py-1 text-xs text-white">
                        {plan.pool.map(playerId => <option key={playerId} value={playerId}>{state.players[playerId]?.name || playerId}</option>)}
                      </select>
                    ))}
                    {lineups[team.color].length === 0 && <p className="text-xs text-slate-400">Sem jogadores disponíveis</p>}
                  </section>
                ))}
              </div>
            </section>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-800 px-3 py-2.5 sm:px-4">
          <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-xs font-medium text-slate-300 hover:bg-slate-800">Voltar à quadra</button>
          <button type="submit" disabled={!plan} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40">
            <CheckCircle2 size={15} /> Confirmar resultado
          </button>
        </footer>
      </form>
    </dialog>
  );
}
