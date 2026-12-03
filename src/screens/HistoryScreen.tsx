import React, { useMemo, useState } from 'react';
import { Activity, ArrowLeft, CalendarDays, ChevronDown, History, List, Shield, Trash2 } from 'lucide-react';
import { WorkoutCalendarView } from '../components/WorkoutCalendarView';
import { useWorkout } from '../context/WorkoutContext';
import { formatPlainWeight } from '../data/RankingEngine';
import { useI18n } from '../i18n/I18nContext';
import { ExerciseSetLogEntity, WorkoutWithSets } from '../types/models';

interface HistoryScreenProps {
  onBackClick: () => void;
}

type HistoryViewMode = 'list' | 'calendar';
type HistoryTypeFilter = 'all' | 'strength' | 'cardio';

export const HistoryScreen: React.FC<HistoryScreenProps> = ({ onBackClick }) => {
  const { historyWorkouts, deleteWorkoutLog } = useWorkout();
  const { t, isRtl } = useI18n();
  const [viewMode, setViewMode] = useState<HistoryViewMode>('list');
  const [typeFilter, setTypeFilter] = useState<HistoryTypeFilter>('all');

  const filteredWorkouts = useMemo(() => {
    if (typeFilter === 'all') return historyWorkouts;
    if (typeFilter === 'cardio') {
      return historyWorkouts.filter((item) => Boolean(item.workoutLog.cardioMetrics));
    }
    return historyWorkouts.filter(
      (item) => !item.workoutLog.cardioMetrics || item.sets.length > 0,
    );
  }, [historyWorkouts, typeFilter]);

  const renderCard = (item: WorkoutWithSets, idx: number) => (
    <WorkoutHistoryCard
      key={item.workoutLog.id}
      workoutWithSets={item}
      index={idx}
      onDelete={() => deleteWorkoutLog(item.workoutLog.id)}
    />
  );

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 animate-enter">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackClick}
            aria-label={t('Back')}
            className="w-10 h-10 rounded-xl bg-[#161B24] border border-white/10 flex items-center justify-center text-[#F0F6FC] hover:bg-[#1F2633] active:scale-95 transition-all shrink-0 cursor-pointer"
          >
            <ArrowLeft className={`w-5 h-5 ${isRtl ? 'rotate-180' : ''}`} />
          </button>
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-[#00E5FF]" />
            <h1 className="text-lg sm:text-xl font-black tracking-wide text-[#F0F6FC]">
              {t('WORKOUT LOG HISTORY')}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex p-1 rounded-xl bg-[#131822]/90 border border-white/10 gap-1"
            role="group"
            aria-label={t('Filter workouts')}
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'strength', label: 'Strength' },
                { id: 'cardio', label: 'Cardio' },
              ] as const
            ).map((tab) => {
              const active = typeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-[#1D2534] text-[#F0F6FC]'
                      : 'text-[#8B949E] hover:text-[#F0F6FC]'
                  }`}
                >
                  {t(tab.label)}
                </button>
              );
            })}
          </div>

          <div className="inline-flex p-1 rounded-xl bg-[#131822]/90 border border-white/10 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/35'
                  : 'text-[#8B949E] hover:text-[#F0F6FC] border border-transparent'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{t('List')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/35'
                  : 'text-[#8B949E] hover:text-[#F0F6FC] border border-transparent'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>{t('Calendar')}</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <WorkoutCalendarView workouts={filteredWorkouts} renderWorkoutCard={renderCard} />
      ) : filteredWorkouts.length === 0 ? (
        <div className="rounded-2xl bg-[#131822]/90 border border-white/10 py-16 px-6 text-center space-y-2 animate-enter">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#1A202D] flex items-center justify-center text-[#6E7681]">
            <History className="w-7 h-7" />
          </div>
          <h2 className="text-base font-bold text-[#8B949E] pt-2">
            {typeFilter === 'cardio'
              ? t('No cardio sessions imported yet')
              : t('No recorded workouts yet')}
          </h2>
          <p className="text-xs text-[#6E7681]">
            {typeFilter === 'cardio'
              ? t('Sync Health Connect or import your Mi Fitness export to view sport and cardio sessions here.')
              : t('Complete your first program session to track your PR!')}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredWorkouts.map((item, idx) => renderCard(item, idx))}
        </div>
      )}
    </div>
  );
};

interface WorkoutHistoryCardProps {
  workoutWithSets: WorkoutWithSets;
  index: number;
  onDelete: () => void;
}

const WorkoutHistoryCard: React.FC<WorkoutHistoryCardProps> = ({
  workoutWithSets,
  index,
  onDelete,
}) => {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const { workoutLog, sets } = workoutWithSets;
  const cardio = workoutLog.cardioMetrics;
  const isCardioOnly = Boolean(cardio) && sets.length === 0;
  const durationMinutes = Math.max(1, Math.round(workoutLog.totalDurationSeconds / 60));

  const formattedDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(workoutLog.timestamp));
    } catch {
      return new Date(workoutLog.timestamp).toLocaleString();
    }
  }, [locale, workoutLog.timestamp]);

  const avgRpe = useMemo(() => {
    const scored = sets.filter(
      (s) => s.isCompleted && typeof s.rpe === 'number' && Number.isFinite(s.rpe),
    );
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, s) => acc + (s.rpe ?? 0), 0);
    return Math.round((sum / scored.length) * 10) / 10;
  }, [sets]);

  const groupedByExercise = useMemo(() => {
    const map = new Map<string, ExerciseSetLogEntity[]>();
    for (const s of sets) {
      const list = map.get(s.exerciseName) ?? [];
      list.push(s);
      map.set(s.exerciseName, list);
    }
    return Array.from(map.entries());
  }, [sets]);

  const formatCardioDuration = (totalSeconds: number) => {
    const mins = Math.max(1, Math.round(totalSeconds / 60));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    if (hrs <= 0) return `${mins}${t('m')}`;
    if (rem === 0) return `${hrs}${t('h')}`;
    return `${hrs}${t('h')} ${rem}${t('m')}`;
  };

  const sourceText =
    workoutLog.source === 'health_connect'
      ? t('Health Connect')
      : workoutLog.source === 'mi_fitness'
        ? t('Mi Fitness')
        : null;

  return (
    <div
      className="rounded-2xl bg-[#131822]/90 border border-white/10 p-4 sm:p-5 transition-colors hover:border-white/20 animate-enter"
      style={{ animationDelay: `${Math.min(index * 45, 250)}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {isCardioOnly && <Activity className="w-4 h-4 text-[#00E5FF] shrink-0" />}
            <h3 className="text-base font-bold text-[#F0F6FC] truncate">
              {t(workoutLog.sessionTitle)}
            </h3>
          </div>
          <p className="text-xs text-[#6E7681] mt-0.5">
            {sourceText ? `${formattedDate} · ${sourceText}` : formattedDate}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onDelete}
            aria-label={t('Delete Log')}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#6E7681] hover:text-[#FF2D6F] hover:bg-[#FF2D6F]/10 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          {sets.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={t(expanded ? 'Collapse' : 'Expand')}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#00E5FF] hover:bg-[#00E5FF]/10 transition-colors cursor-pointer"
            >
              <ChevronDown
                className={`w-5 h-5 transition-transform duration-200 ${
                  expanded ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}
        </div>
      </div>

      {isCardioOnly && cardio ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-bold">
          <span className="text-[#00E676] font-mono-num">
            {`${t('Duration')}: ${formatCardioDuration(workoutLog.totalDurationSeconds)}`}
          </span>
          {typeof cardio.distanceMeters === 'number' && cardio.distanceMeters > 0 && (
            <span className="text-[#00E5FF] font-mono-num">
              {`${(cardio.distanceMeters / 1000).toFixed(2)} ${t('km')}`}
            </span>
          )}
          {typeof cardio.caloriesBurned === 'number' && cardio.caloriesBurned > 0 && (
            <span className="text-[#FF9E40] font-mono-num">
              {`${cardio.caloriesBurned.toLocaleString()} ${t('kcal')}`}
            </span>
          )}
          {typeof cardio.avgHeartRate === 'number' && cardio.avgHeartRate > 0 && (
            <span className="text-[#FF6B8B] font-mono-num">
              {`${t('Avg HR')}: ${cardio.avgHeartRate} ${t('bpm')}`}
            </span>
          )}
          {typeof cardio.maxHeartRate === 'number' && cardio.maxHeartRate > 0 && (
            <span className="text-[#8B949E] font-mono-num">
              {`${t('Max HR')}: ${cardio.maxHeartRate} ${t('bpm')}`}
            </span>
          )}
          {typeof cardio.steps === 'number' && cardio.steps > 0 && (
            <span className="text-[#C9D1D9] font-mono-num">
              {`${cardio.steps.toLocaleString()} ${t('Steps')}`}
            </span>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-bold">
          <span className="text-[#FF9E40] font-mono-num">
            {t(`Target 1RM: ${formatPlainWeight(workoutLog.target1RM)} ${workoutLog.unit}`)}
          </span>
          <span className="text-[#00E676] font-mono-num">
            {t(`Duration: ${durationMinutes}m`)}
          </span>
          {avgRpe !== null && (
            <span className="text-[#FFC21A] font-mono-num">
              {t(`Avg RPE: ${avgRpe}`)}
            </span>
          )}
        </div>
      )}

      {sets.length > 0 && (
        <div className="accordion-content" data-open={expanded ? 'true' : 'false'}>
          <div className="accordion-inner">
            <div className="mt-4 pt-3 border-t border-white/[0.06] space-y-3">
              {groupedByExercise.map(([exerciseName, setLogs]) => (
                <div key={exerciseName} className="space-y-1.5">
                  <div className="text-xs font-bold text-[#00E5FF]">{t(exerciseName)}</div>
                  <div className="space-y-1 ps-2">
                    {setLogs.map((set) => {
                      const hasRpe = typeof set.rpe === 'number' && Number.isFinite(set.rpe);
                      const rpeBadgeClass =
                        (set.rpe ?? 0) >= 9
                          ? 'bg-[#FF2D55]/15 border-[#FF2D55]/40 text-[#FF6B8B]'
                          : (set.rpe ?? 0) >= 7.5
                            ? 'bg-[#FFC21A]/15 border-[#FFC21A]/40 text-[#FFC21A]'
                            : 'bg-[#00E5FF]/15 border-[#00E5FF]/40 text-[#00E5FF]';

                      return (
                        <div key={set.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={set.isCompleted ? 'text-[#F0F6FC]' : 'text-[#6E7681]'}>
                              {t(
                                `Set ${set.setIndex}: ${formatPlainWeight(set.actualWeight)} ${workoutLog.unit} x ${set.actualReps} reps`,
                              )}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {hasRpe && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold font-mono-num ${rpeBadgeClass}`}
                                >
                                  {t('RPE')} {set.rpe}
                                </span>
                              )}
                              {set.isCompleted && (
                                <span className="text-[11px] font-bold text-[#00E676]">
                                  {t('Completed')}
                                </span>
                              )}
                            </div>
                          </div>
                          {Array.isArray(set.accessories) && set.accessories.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 ps-1">
                              {set.accessories.map((acc) => (
                                <span
                                  key={acc}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FF2D55]/15 border border-[#FF2D55]/30 text-[10px] font-semibold text-[#FF6B8B]"
                                >
                                  <Shield className="w-2.5 h-2.5" />
                                  <span>{t(acc)}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
