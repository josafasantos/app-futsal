import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { BarChart3, Clock } from 'lucide-react';
import { REPORT_PERIODS, filterReportHistory, type ReportPeriod } from '../utils/reports';

export const ReportsView: React.FC = () => {
  const { state, historyLoading } = useApp();
  const [reportTab, setReportTab] = useState<'goals' | 'matches' | 'history' | 'attendance'>('goals');
  const [period, setPeriod] = useState<ReportPeriod>('all');

  const players = new Map(Object.entries(state.players));
  const {
    matches: matchHistory,
    attendance: attendanceHistory,
    description: periodDescription
  } = filterReportHistory(state.matchHistory, state.attendanceHistory, period);

  // 1. Goal Scorers calculation (Artilharia)
  const goalCounts = new Map<string, { id: string; name: string; count: number }>();
  matchHistory.forEach(match => {
    match.goals.forEach(goal => {
      if (!goal.playerId) return;
      const player = players.get(goal.playerId);
      if (!player) return;
      const count = goalCounts.get(player.id);
      if (count) count.count += 1;
      else goalCounts.set(player.id, { id: player.id, name: player.name, count: 1 });
    });
  });

  const sortedScorers = [...goalCounts.values()].sort((a, b) => b.count - a.count);

  // 2. Player Performance (Vitórias, Empates, Derrotas, Aproveitamento)
  const statsMap = new Map(Array.from(players.values(), player => [
    player.id, { id: player.id, name: player.name, matches: 0, wins: 0, points: 0 }
  ]));

  matchHistory.forEach(match => {
    for (const [side, team] of [['A', match.teamA], ['B', match.teamB]] as const) {
      for (const id of team.playerIds) {
        const stats = statsMap.get(id);
        if (!stats) continue;
        stats.matches += 1;
        if (match.winner === side) {
          stats.wins += 1;
          stats.points += 3;
        } else if (match.winner === 'DRAW') {
          stats.points += 1;
        }
      }
    }
  });

  const sortedStats = [...statsMap.values()]
    .filter(s => s.matches > 0)
    .sort((a, b) => b.wins - a.wins || b.points - a.points);

  const formatDuration = (totalSec?: number) => {
    if (totalSec === undefined || totalSec === null) return null;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-20 md:pb-6">
      {/* Header and Subnavigation */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5">
        <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 mb-3">
          <BarChart3 size={18} className="text-emerald-400" />
          <span>Relatórios e Estatísticas da Pelada</span>
        </h2>
        {historyLoading && <p role="status" className="mb-3 text-xs text-slate-400">Carregando histórico… O placar e a presença já podem ser usados.</p>}

        {/* Tab Selector */}
        <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs overflow-x-auto gap-1">
          {[
            { id: 'goals' as const, label: '⚽ Artilharia' },
            { id: 'matches' as const, label: '🏆 Vitórias & Jogos' },
            { id: 'history' as const, label: '📜 Histórico' },
            { id: 'attendance' as const, label: '📅 Presenças' }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setReportTab(t.id)}
              className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                reportTab === t.id
                  ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Period Filter */}
        <div className="mt-3 space-y-1.5">
          <div role="group" aria-label="Filtrar por período" className="flex flex-wrap gap-1.5 text-xs">
            {REPORT_PERIODS.map(p => (
              <button
                key={p.id}
                type="button"
                aria-pressed={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 rounded-lg border font-medium transition-colors ${
                  period === p.id
                    ? 'bg-emerald-950/80 border-emerald-700 text-emerald-300 font-semibold shadow-sm'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            {periodDescription} · {matchHistory.length} {matchHistory.length === 1 ? 'partida' : 'partidas'}
            {reportTab === 'attendance' && ` · ${attendanceHistory.length} ${attendanceHistory.length === 1 ? 'dia' : 'dias'}`}
          </p>
        </div>
      </div>

      {/* Content per Tab */}

      {/* Tab: Goals / Artilharia */}
      {reportTab === 'goals' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
          <div className="p-3.5 border-b border-slate-800 text-xs font-bold text-slate-400 uppercase tracking-wider flex justify-between">
            <span>Jogador</span>
            <span>Gols Marcados</span>
          </div>

          <div className="divide-y divide-slate-800/60 max-h-[500px] overflow-y-auto">
            {sortedScorers.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                {historyLoading
                  ? 'Carregando histórico…'
                  : period !== 'all'
                    ? 'Nenhum gol registrado com autor neste período.'
                    : 'Nenhum gol registrado com autor nas partidas concluídas.'}
              </div>
            ) : (
              sortedScorers.map((s, idx) => (
                <div key={s.id} className="p-3 flex items-center justify-between text-xs sm:text-sm">
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs ${
                      idx === 0 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' :
                      idx === 1 ? 'bg-slate-300/20 text-slate-300 border border-slate-300/40' :
                      idx === 2 ? 'bg-amber-700/20 text-amber-600 border border-amber-700/40' :
                      'bg-slate-800 text-slate-400'
                    }`}>
                      {idx + 1}
                    </span>
                    <span className="font-semibold text-white">{s.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-emerald-400 font-bold text-base">
                    <span>{s.count}</span>
                    <span className="text-xs text-slate-400 font-normal">gol{s.count > 1 ? 's' : ''}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab: Matches / Vitórias */}
      {reportTab === 'matches' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
          <div className="p-3.5 border-b border-slate-800 text-xs font-bold text-slate-400 uppercase tracking-wider grid grid-cols-12">
            <span className="col-span-6">Jogador</span>
            <span className="col-span-2 text-center">Jogos</span>
            <span className="col-span-2 text-center">Vitórias</span>
            <span className="col-span-2 text-right">Aprov.</span>
          </div>

          <div className="divide-y divide-slate-800/60 max-h-[500px] overflow-y-auto">
            {sortedStats.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                {historyLoading
                  ? 'Carregando histórico…'
                  : period !== 'all'
                    ? 'Nenhuma partida registrada neste período.'
                    : 'Nenhuma partida registrada ainda.'}
              </div>
            ) : (
              sortedStats.map((s, idx) => {
                const performance = s.matches > 0 ? Math.round((s.points / (s.matches * 3)) * 100) : 0;
                return (
                  <div key={s.id} className="p-3 grid grid-cols-12 items-center text-xs sm:text-sm">
                    <div className="col-span-6 flex items-center gap-2 truncate">
                      <span className="text-xs text-slate-500 font-mono w-4">{idx + 1}.</span>
                      <span className="font-semibold text-white truncate">{s.name}</span>
                    </div>
                    <div className="col-span-2 text-center font-mono text-slate-300">
                      {s.matches}
                    </div>
                    <div className="col-span-2 text-center font-mono text-emerald-400 font-bold">
                      {s.wins}
                    </div>
                    <div className="col-span-2 text-right font-mono font-semibold text-slate-200">
                      {performance}%
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab: History */}
      {reportTab === 'history' && (
        <div className="space-y-3">
          {matchHistory.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-500 text-xs">
              {historyLoading
                ? 'Carregando histórico…'
                : period !== 'all'
                  ? 'Nenhuma partida registrada neste período.'
                  : 'Nenhuma partida finalizada no histórico.'}
            </div>
          ) : (
            matchHistory.map((m, idx) => (
              <div key={m.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs space-y-2">
                <div className="flex justify-between items-center text-slate-400 border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">Partida #{matchHistory.length - idx}</span>
                    {m.durationSeconds !== undefined && (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-mono bg-slate-950 px-2 py-0.5 rounded-md border border-slate-800 text-emerald-400 font-semibold"
                        title="Tempo jogado no cronômetro"
                      >
                        <Clock size={11} className="text-emerald-400" />
                        <span>{formatDuration(m.durationSeconds)} jogados</span>
                      </span>
                    )}
                  </div>
                  <span>{m.playedAt}</span>
                </div>

                <div className="flex items-center justify-between py-1 text-sm">
                  <div className={`font-bold ${m.winner === 'A' ? 'text-emerald-400' : 'text-slate-300'}`}>
                    {m.teamA.name} ({m.teamA.score})
                  </div>
                  <span className="text-slate-500 font-mono text-xs">x</span>
                  <div className={`font-bold ${m.winner === 'B' ? 'text-blue-400' : 'text-slate-300'}`}>
                    ({m.teamB.score}) {m.teamB.name}
                  </div>
                </div>

                {m.goals.length > 0 && (
                  <div className="text-[11px] text-slate-400 pt-1 flex flex-wrap gap-1.5">
                    {m.goals.map(g => {
                      const scorer = g.playerId ? players.get(g.playerId) : undefined;
                      const teamName = g.team === 'A' ? m.teamA.name : m.teamB.name;
                      return (
                        <span key={g.id} className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                          ⚽ {scorer?.name || teamName} ({g.minute}')
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab: Attendance / Presenças */}
      {reportTab === 'attendance' && (
        <div className="space-y-3">
          {attendanceHistory.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-500 text-xs">
              {historyLoading
                ? 'Carregando histórico…'
                : period !== 'all'
                  ? 'Nenhum registro de presença neste período.'
                  : 'Nenhum registro de presença arquivado.'}
            </div>
          ) : (
            attendanceHistory.map(record => {
              const presentNames = record.presentPlayers
                .map(p => players.get(p.id))
                .filter((p): p is NonNullable<typeof p> => Boolean(p))
                .map(p => p.name);
              return (
                <div key={record.dayId} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs space-y-2.5">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                    <span className="font-semibold text-white">Pelada de {record.date}</span>
                    <span className="text-emerald-400 font-semibold">{presentNames.length} presentes</span>
                  </div>
                  {presentNames.length === 0 ? (
                    <p className="text-slate-500">Nenhum jogador cadastrado ativo neste registro.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {presentNames.map((name, idx) => (
                        <span key={`${record.dayId}-${idx}`} className="bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800 text-slate-200">
                          {name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
