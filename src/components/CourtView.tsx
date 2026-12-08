import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Minus,
  ArrowLeftRight,
  UserMinus,
  CheckCircle2,
  Clock,
  AlertCircle,
  Trophy,
  Users
} from 'lucide-react';
import { GoalModal } from './GoalModal';
import { getCourtSides } from '../utils/domain';
import { QueueSubstitutionModal } from './QueueSubstitutionModal';
import { PlayerSwapModal } from './PlayerSwapModal';
import { MatchResultModal } from './MatchResultModal';

function teamMatchLabel(completed: number) {
  return ['Primeiro jogo', 'Segunda partida', 'Terceira partida'][completed] ?? `${completed + 1}ª partida`;
}

export const CourtView: React.FC = () => {
  const {
    state,
    startInitialGame,
    removeLastGoal,
    toggleTimer,
    resetTimer,
    setActiveTab,
    startDay
  } = useApp();

  const [goalModalTeam, setGoalModalTeam] = useState<'A' | 'B' | null>(null);
  const [substitution, setSubstitution] = useState<{ matchId: string; playerId: string } | null>(null);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [reviewMatchId, setReviewMatchId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const match = state.currentMatch;
  const teamSize = state.settings.teamSize;
  const neededPlayers = teamSize * 2;
  const presentCount = state.presentPlayers.length;

  // Live timer tick when running
  React.useEffect(() => {
    if (!match?.timer.isRunning) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [match?.timer.isRunning]);

  // Format seconds to MM:SS
  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const currentSeconds = match
    ? match.timer.accumulatedSeconds +
      (match.timer.isRunning && match.timer.lastStartedAt
        ? Math.max(0, Math.floor((now - match.timer.lastStartedAt) / 1000))
        : 0)
    : 0;
  const durationSeconds = state.settings.matchDurationMinutes * 60;
  const isTimeOver = currentSeconds >= durationSeconds;

  // Case 1: Day is closed
  if (!state.dayActive) {
    const lastMatch = state.lastMatchResult ?? state.matchHistory.reduce<(typeof state.matchHistory)[number] | undefined>(
      (latest, result) => !latest || result.timestamp > latest.timestamp ? result : latest,
      undefined
    );
    return (
      <div className="max-w-2xl mx-auto text-center py-12 px-4 space-y-4">
        <div className="w-16 h-16 bg-slate-800/80 rounded-2xl flex items-center justify-center mx-auto text-3xl shadow-inner border border-slate-700">
          ⚽
        </div>
        <h2 className="text-xl font-bold text-white">Nenhum dia de jogo aberto</h2>
        <p className="text-slate-400 text-sm max-w-md mx-auto">
          Inicie o dia para abrir o registro de presença, formação dos times e o placar.
        </p>
        {lastMatch && (
          <section className="mx-auto max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-2 text-sm font-semibold text-slate-400">Último placar salvo</h3>
            <p className="text-base font-bold text-white">
              {lastMatch.teamA.name} {lastMatch.teamA.score} × {lastMatch.teamB.score} {lastMatch.teamB.name}
            </p>
          </section>
        )}
        <div className="pt-2">
          <button
            onClick={startDay}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-6 py-2.5 rounded-xl shadow-lg shadow-emerald-950/50 transition-all inline-flex items-center gap-2 text-sm"
          >
            <Play size={16} />
            <span>Iniciar Dia Agora</span>
          </button>
        </div>
      </div>
    );
  }

  // Case 2: Day is open, but match hasn't started yet
  if (!match) {
    const canStart = presentCount >= neededPlayers;

    return (
      <div className="max-w-2xl mx-auto py-8 px-4 space-y-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 bg-emerald-950/80 border border-emerald-700/50 rounded-2xl flex items-center justify-center mx-auto text-2xl">
            📋
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Preparando Partida Inicial</h2>
            <p className="text-slate-400 text-xs mt-1">
              Formato: <span className="text-emerald-400 font-semibold">{teamSize} contra {teamSize}</span> ({neededPlayers} jogadores em quadra)
            </p>
          </div>

          <div className="p-4 bg-slate-950/70 rounded-xl border border-slate-800 inline-block w-full max-w-sm">
            <div className="flex justify-between items-center text-xs font-medium text-slate-300 mb-1.5">
              <span>Jogadores presentes no local:</span>
              <span className="font-bold text-white">{presentCount} / {neededPlayers}</span>
            </div>
            <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${canStart ? 'bg-emerald-500' : 'bg-amber-500'}`}
                style={{ width: `${Math.min(100, (presentCount / neededPlayers) * 100)}%` }}
              />
            </div>
            {!canStart && (
              <p className="text-[11px] text-amber-400/90 mt-2 flex items-center justify-center gap-1">
                <AlertCircle size={13} />
                <span>Faltam {neededPlayers - presentCount} jogadores confirmarem chegada</span>
              </p>
            )}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3">
            <button
              disabled={!canStart}
              onClick={startInitialGame}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold px-6 py-3 rounded-xl shadow-lg shadow-emerald-950/60 transition-all flex items-center justify-center gap-2 text-sm"
            >
              <Trophy size={16} />
              <span>Sortear Times e Iniciar</span>
            </button>
            <button
              onClick={() => setActiveTab('presence')}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-5 py-3 rounded-xl border border-slate-700 transition-colors text-sm"
            >
              Confirmar Chegadas na Presença
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 3: Match is in progress
  const nextTeamPlayerIds = state.queue.slice(0, teamSize);

  const getTeamVisuals = (isRed: boolean) => {
    if (isRed) {
      return {
        dot: 'bg-rose-500 shadow-sm shadow-rose-500/50',
        scoreColor: 'text-rose-400',
        golBtn: 'bg-rose-600 hover:bg-rose-500 text-white shadow-md shadow-rose-950/50',
        badge: 'bg-rose-950/80 border-rose-800/80 text-rose-300',
        border: 'border-rose-900/40'
      };
    }
    return {
      dot: 'bg-blue-500 shadow-sm shadow-blue-500/50',
      scoreColor: 'text-blue-400',
      golBtn: 'bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-950/50',
      badge: 'bg-blue-950/80 border-blue-800/80 text-blue-300',
      border: 'border-blue-900/40'
    };
  };

  const { blue, red } = getCourtSides(match);
  const blueTeam = blue === 'A' ? match.teamA : match.teamB;
  const redTeam = red === 'A' ? match.teamA : match.teamB;
  const themeA = getTeamVisuals(false);
  const themeB = getTeamVisuals(true);

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-6">
      {/* Time expired warning */}
      {isTimeOver && (
        <div className="bg-rose-950/80 border border-rose-800/80 text-rose-200 px-4 py-2.5 rounded-2xl flex items-center justify-between text-xs sm:text-sm animate-pulse shadow-lg">
          <div className="flex items-center gap-2 font-semibold">
            <Clock size={16} className="text-rose-400" />
            <span>Tempo regulamentar esgotado ({state.settings.matchDurationMinutes} min)!</span>
          </div>
          <button
            onClick={() => setReviewMatchId(match.id)}
            className="bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs px-3 py-1.5 rounded-lg shadow-sm"
          >
            Finalizar Partida
          </button>
        </div>
      )}

      {/* Main Scoreboard & Timer Card */}
      <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-3 sm:p-6 shadow-xl relative overflow-hidden">
        {/* Glow ambient background */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-80 h-32 bg-emerald-500/10 blur-3xl pointer-events-none rounded-full" />

        {/* Match Header Info */}
        <div className="flex justify-between items-center text-xs text-slate-400 border-b border-slate-800/70 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-semibold text-slate-200">Partida em Andamento</span>
          </div>

          <div className="text-slate-400">
            Formato: <span className="text-emerald-400 font-semibold">{teamSize}x{teamSize}</span>
          </div>
        </div>

        {/* Score & Timer Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-4">
          {/* Team A */}
          <div className={`min-w-0 flex flex-col gap-2 bg-slate-950/70 border ${themeA.border} rounded-2xl p-2 sm:p-4 text-center relative shadow-lg`}>
            <div className="flex items-center justify-center gap-1.5 sm:gap-2">
              <span className={`size-2.5 sm:size-3.5 shrink-0 rounded-full ${themeA.dot}`} />
              <h3 className="font-bold text-white text-sm sm:text-lg">
                Time Azul
              </h3>
            </div>
            <div className={`self-center ${themeA.badge} border text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-medium`}>
              {teamMatchLabel(blueTeam.consecutiveMatches)}
            </div>

            <div className={`text-5xl sm:text-6xl font-black ${themeA.scoreColor} tracking-tight py-1 font-mono`}>
              {blueTeam.score}
            </div>

            <div className="mt-auto flex justify-center gap-1 sm:gap-2 pt-1">
              <button
                onClick={() => setGoalModalTeam(blue)}
                className={`min-w-0 flex-1 ${themeA.golBtn} min-h-10 font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1`}
              >
                <Plus size={15} />
                <span>GOL</span>
              </button>
              {match.goals.length > 0 && (
                <button
                  onClick={() => removeLastGoal(blue)}
                  disabled={!match.goals.some(g => g.team === blue)}
                  title="Desfazer último gol do Time Azul"
                  className="shrink-0 p-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl border border-slate-700 disabled:invisible"
                >
                  <Minus size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Center: Live Timer */}
          <div className="col-span-2 order-first md:col-span-1 md:order-none flex flex-col items-center justify-center py-2 space-y-2">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest flex items-center gap-1">
              <Clock size={13} />
              <span>Cronômetro</span>
            </div>

            <div className={`font-mono text-4xl sm:text-5xl font-black tracking-wider ${
              isTimeOver
                ? 'text-rose-500 animate-pulse'
                : match.timer.isRunning
                ? 'text-emerald-400'
                : 'text-slate-300'
            }`}>
              {formatTimer(currentSeconds)}
            </div>

            <div className="text-[11px] text-slate-400">
              Duração: {state.settings.matchDurationMinutes} min
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => toggleTimer(!match.timer.isRunning)}
                className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-md transition-all ${
                  match.timer.isRunning
                    ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-950/40'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40'
                }`}
              >
                {match.timer.isRunning ? <Pause size={14} /> : <Play size={14} />}
                <span>{match.timer.isRunning ? 'Pausar' : 'Iniciar'}</span>
              </button>

              <button
                onClick={resetTimer}
                title="Zerar cronômetro"
                className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl border border-slate-700 transition-colors"
              >
                <RotateCcw size={14} />
              </button>
            </div>
          </div>

          {/* Team B */}
          <div className={`min-w-0 flex flex-col gap-2 bg-slate-950/70 border ${themeB.border} rounded-2xl p-2 sm:p-4 text-center relative shadow-lg`}>
            <div className="flex items-center justify-center gap-1.5 sm:gap-2">
              <span className={`size-2.5 sm:size-3.5 shrink-0 rounded-full ${themeB.dot}`} />
              <h3 className="font-bold text-white text-sm sm:text-lg">
                Time Vermelho
              </h3>
            </div>
            <div className={`self-center ${themeB.badge} border text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-medium`}>
              {teamMatchLabel(redTeam.consecutiveMatches)}
            </div>

            <div className={`text-5xl sm:text-6xl font-black ${themeB.scoreColor} tracking-tight py-1 font-mono`}>
              {redTeam.score}
            </div>

            <div className="mt-auto flex justify-center gap-1 sm:gap-2 pt-1">
              <button
                onClick={() => setGoalModalTeam(red)}
                className={`min-w-0 flex-1 ${themeB.golBtn} min-h-10 font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1`}
              >
                <Plus size={15} />
                <span>GOL</span>
              </button>
              {match.goals.length > 0 && (
                <button
                  onClick={() => removeLastGoal(red)}
                  disabled={!match.goals.some(g => g.team === red)}
                  title="Desfazer último gol do Time Vermelho"
                  className="shrink-0 p-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl border border-slate-700 disabled:invisible"
                >
                  <Minus size={15} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Goals List (Recent actions) */}
        {match.goals.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap gap-2 items-center text-xs">
            <span className="text-slate-400 font-semibold">Gols:</span>
            {match.goals.map(g => (
              <span
                key={g.id}
                className="bg-slate-800/90 border border-slate-700/70 px-2.5 py-1 rounded-lg text-slate-200 flex items-center gap-1.5"
              >
                <span>⚽</span>
                <span className="font-medium">{g.playerName || (g.team === blue ? 'Time Azul' : 'Time Vermelho')}</span>
                <span className="text-[10px] text-slate-400">{g.minute}'</span>
              </span>
            ))}
          </div>
        )}

        {/* Actions bar */}
        <div className="mt-4 pt-3 border-t border-slate-800/80 grid gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <button
            onClick={() => setShowSwapModal(true)}
            className="min-h-10 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <ArrowLeftRight size={14} className="text-emerald-400" />
            <span>Trocar jogadores entre os times</span>
          </button>

          <button
            onClick={() => setReviewMatchId(match.id)}
            className="min-h-10 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors sm:ml-auto"
          >
            <CheckCircle2 size={16} />
            <span>Confirmar Resultado e Rodar Fila</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-4">
        {[
          { name: 'Time Azul', players: blueTeam.playerIds, dot: themeA.dot },
          { name: 'Time Vermelho', players: redTeam.playerIds, dot: themeB.dot }
        ].map(team => (
          <section key={team.name} aria-label={team.name} className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900 p-2 sm:p-4">
            <div className="mb-3 flex flex-col items-start justify-between gap-1 border-b border-slate-800 pb-2 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <span className={'size-2.5 shrink-0 rounded-full ' + team.dot} />
                <h4 className="text-sm font-bold text-white">{team.name}</h4>
              </div>
              <span className="text-xs text-slate-400">{team.players.length} jogadores</span>
            </div>
            <div className="space-y-1.5">
              {team.players.map(id => {
                const player = state.players[id];
                const name = player?.name || id;
                return (
                  <div key={id} className="flex items-center justify-between gap-1 rounded-xl border border-slate-800/60 bg-slate-950/60 p-1 text-xs sm:p-2">
                    <div className="truncate font-medium text-slate-200">
                      {name}
                      {player?.nickname && <span className="ml-1 text-slate-400">({player.nickname})</span>}
                    </div>
                    <button onClick={() => setSubstitution({ matchId: match.id, playerId: id })}
                      disabled={state.queue.length === 0} aria-label={'Substituir ' + name}
                      className="flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded px-1 text-slate-400 transition-colors hover:text-amber-400 disabled:opacity-30 disabled:hover:text-slate-400">
                      <UserMinus size={14} />
                      <span className="hidden sm:inline">Substituir</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Next Team Waiting Preview */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-2 sm:p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-amber-400" />
            <h4 className="font-bold text-white text-sm">Próximo Time a Entrar</h4>
          </div>
          <button
            onClick={() => setActiveTab('queue')}
            className="text-xs text-emerald-400 hover:underline font-semibold"
          >
            Ver fila completa ({state.queue.length})
          </button>
        </div>

        {nextTeamPlayerIds.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">Nenhum jogador na fila de espera.</p>
        ) : (
          <div>
            <div className="flex flex-wrap gap-2 pt-1">
              {nextTeamPlayerIds.map((id, index) => {
                const player = state.players[id];
                const isFirstTimer = !state.hasPlayedToday.includes(id);
                const waited = state.queueWaitCounts?.[id] ?? 0;
                return (
                  <span
                    key={id}
                    className="bg-slate-950/80 border border-slate-800 px-3 py-1.5 rounded-xl text-xs text-slate-200 font-medium flex items-center gap-1.5"
                  >
                    <span className="w-4 h-4 rounded-full bg-slate-800 text-[10px] text-slate-400 flex items-center justify-center font-bold">
                      {index + 1}
                    </span>
                    <span>{player?.name || id}</span>
                    {isFirstTimer && (
                      <span className="text-[10px] bg-emerald-950 text-emerald-400 border border-emerald-800 px-1.5 py-0.2 rounded font-semibold">
                        1ª Partida
                      </span>
                    )}
                    {waited > 0 && (
                      <span
                        className="text-[10px] bg-amber-950/70 text-amber-300 border border-amber-800/70 px-1.5 py-0.2 rounded font-semibold"
                        title="Partidas aguardadas na fila desde a chegada"
                      >
                        {waited} {waited === 1 ? 'espera' : 'esperas'}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
            {nextTeamPlayerIds.length < teamSize && (
              <p className="text-[11px] text-amber-400/90 mt-2 flex items-center gap-1">
                <AlertCircle size={12} />
                <span>Time incompleto: faltam {teamSize - nextTeamPlayerIds.length} jogadores na fila</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {substitution?.matchId === match.id && (
        <QueueSubstitutionModal playerId={substitution.playerId} onClose={() => setSubstitution(null)} />
      )}
      {goalModalTeam && (
        <GoalModal team={goalModalTeam} onClose={() => setGoalModalTeam(null)} />
      )}
      {showSwapModal && (
        <PlayerSwapModal onClose={() => setShowSwapModal(false)} />
      )}

      {reviewMatchId === match.id && <MatchResultModal onClose={() => setReviewMatchId(null)} />}
    </div>
  );
};
