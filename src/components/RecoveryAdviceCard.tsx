import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Bell, BellRing, ChevronDown, ChevronUp, HeartPulse, Play } from 'lucide-react';
import { TargetLiftKind } from './Edit1RMModal';
import { useWorkout } from '../context/WorkoutContext';
import {
  AdviceCategory,
  AdviceTone,
  buildTrainingAdviceReport,
  MuscleRecoveryState,
  RecoveryStatus,
} from '../data/TrainingAdvisor';
import { muscleNameArabic } from '../i18n/ArabicData';
import { useI18n } from '../i18n/I18nContext';
import { MUSCLE_DISPLAY_NAMES } from '../types/models';

interface RecoveryAdviceCardProps {
  onQuickStart: (exerciseId: string | null) => void;
  onStartLiftGoal: (liftKind: TargetLiftKind) => void;
  onOpenSplits: () => void;
}

type AdviceFilter = 'all' | 'recovery' | 'performance';

function statusMeta(status: RecoveryStatus): { labelKey: string; color: string } {
  switch (status) {
    case 'fresh':
      return { labelKey: 'Ready', color: '#00E676' };
    case 'recovering':
      return { labelKey: 'Recovering', color: '#FFC21A' };
    case 'fatigued':
      return { labelKey: 'Fatigued', color: '#FF2D55' };
  }
}

function toneMeta(tone: AdviceTone): { labelKey: string; color: string } {
  switch (tone) {
    case 'positive':
      return { labelKey: 'Optimal', color: '#00E676' };
    case 'caution':
      return { labelKey: 'Caution', color: '#FFC21A' };
    case 'action':
      return { labelKey: 'Focus', color: '#00E5FF' };
  }
}

function categoryMatches(category: AdviceCategory, filter: AdviceFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'recovery') return category === 'recovery';
  return category === 'performance' || category === 'balance';
}

export const RecoveryAdviceCard: React.FC<RecoveryAdviceCardProps> = ({
  onQuickStart,
  onStartLiftGoal,
  onOpenSplits,
}) => {
  const {
    historyWorkouts,
    muscleRanks,
    weightUnit,
    language,
    healthMetrics,
    adviceNotificationSettings,
    updateAdviceNotificationSettings,
    sendAdviceNotificationNow,
  } = useWorkout();
  const { t, isRtl } = useI18n();
  const isArabic = language.code === 'ar';

  const [nowMs] = useState(() => Date.now());
  const [filter, setFilter] = useState<AdviceFilter>('all');
  const [showAllMuscles, setShowAllMuscles] = useState(false);
  const [notifyStatus, setNotifyStatus] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [sendingNotify, setSendingNotify] = useState(false);

  const report = useMemo(
    () => buildTrainingAdviceReport(historyWorkouts, muscleRanks, weightUnit, isArabic, nowMs, healthMetrics),
    [historyWorkouts, muscleRanks, weightUnit, isArabic, nowMs, healthMetrics],
  );

  const handleNotifyClick = async () => {
    setSendingNotify(true);
    setNotifyStatus(null);
    try {
      if (!adviceNotificationSettings.enabled) {
        await updateAdviceNotificationSettings({ enabled: true });
      }
      const res = await sendAdviceNotificationNow();
      if (res.sent) {
        setNotifyStatus({ tone: 'success', text: t('Advice notification sent!') });
      } else if (res.reason === 'unsupported') {
        setNotifyStatus({
          tone: 'error',
          text: t('Notifications are not supported on this device or browser.'),
        });
      } else {
        setNotifyStatus({
          tone: 'error',
          text: t(
            'Notification permission was denied. Allow notifications in system or browser settings.',
          ),
        });
      }
    } finally {
      setSendingNotify(false);
    }
  };

  const orderedMuscles = useMemo(() => {
    const worked = report.muscleRecovery
      .filter((m) => m.hoursSinceLastWorked !== null || m.setsLast7Days > 0)
      .sort((a, b) => a.recoveryPercent - b.recoveryPercent);
    const unworked = report.muscleRecovery.filter(
      (m) => m.hoursSinceLastWorked === null && m.setsLast7Days === 0,
    );
    return [...worked, ...unworked];
  }, [report.muscleRecovery]);

  const visibleMuscles: MuscleRecoveryState[] = showAllMuscles
    ? orderedMuscles
    : orderedMuscles.slice(0, 6);

  const filteredAdvices = useMemo(
    () => report.advices.filter((a) => categoryMatches(a.category, filter)),
    [report.advices, filter],
  );

  const readinessColor =
    report.overallReadinessPercent >= 85
      ? '#00E676'
      : report.overallReadinessPercent >= 60
        ? '#FFC21A'
        : '#FF2D55';

  return (
    <section
      className="relative overflow-hidden rounded-2xl bg-[#131822]/90 border border-white/10 p-4 sm:p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] animate-enter"
      style={{ animationDelay: '130ms' }}
    >
      <div className="pointer-events-none absolute -top-24 -start-20 w-64 h-64 rounded-full bg-[#00E676]/8 blur-3xl" />

      {/* Header Row */}
      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[#00E676]">
            <HeartPulse className="w-4 h-4" />
            <span>{t('RECOVERY & TRAINING ADVICE')}</span>
          </div>
          <p className="mt-1 text-xs text-[#8B949E]">
            {report.hasData
              ? `${t('Overall readiness')}: `
              : t('Personalized guidance from muscle recovery, recent RPE, and 1RM progression')}
            {report.hasData && (
              <span className="font-mono-num font-extrabold" style={{ color: readinessColor }}>
                {report.overallReadinessPercent}%
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {report.hasData && (
            <div
              className="inline-flex items-center p-1 rounded-xl bg-[#0D1119] border border-white/10 shrink-0"
              role="group"
              aria-label={t('Filter advice')}
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'recovery', label: 'Recovery' },
                  { id: 'performance', label: 'Performance' },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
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
          )}

          <button
            type="button"
            disabled={sendingNotify}
            onClick={handleNotifyClick}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
              adviceNotificationSettings.enabled
                ? 'bg-[#00E676]/12 border-[#00E676]/35 text-[#00E676] hover:bg-[#00E676]/20'
                : 'bg-[#19202D] border-white/15 text-[#C9D1D9] hover:border-[#00E676]/50 hover:text-[#00E676]'
            }`}
            title={t('Send Advice Now')}
          >
            {adviceNotificationSettings.enabled ? (
              <BellRing className="w-3.5 h-3.5" />
            ) : (
              <Bell className="w-3.5 h-3.5" />
            )}
            <span>{t('Notify')}</span>
          </button>
        </div>
      </div>

      {notifyStatus && (
        <p
          className={`relative mt-2.5 text-xs font-medium ${
            notifyStatus.tone === 'success' ? 'text-[#00E676]' : 'text-[#FF6B8B]'
          }`}
        >
          {notifyStatus.text}
        </p>
      )}

      {!report.hasData ? (
        <div className="relative mt-4 rounded-xl bg-[#0D1119]/75 border border-dashed border-white/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#F0F6FC]">
              {t('Log your first session to unlock recovery insights')}
            </h3>
            <p className="text-xs text-[#8B949E] max-w-xl leading-relaxed">
              {t(
                'Once you record completed sets, each muscle group recovery status, plateau alerts, and recommended next lifts will appear here.',
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onQuickStart('ex_bench')}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00E676] to-[#2EE6C5] text-[#080A0F] font-extrabold text-xs flex items-center gap-1.5 hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{t('Start Session')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSplits}
              className="px-4 py-2.5 rounded-xl bg-[#19202D] border border-white/10 text-xs font-bold text-[#F0F6FC] hover:bg-[#222B3D] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('Browse Splits')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Muscle Recovery Strip */}
          <div className="relative mt-4 pt-3.5 border-t border-white/10">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-[11px] font-bold tracking-wider text-[#8B949E] uppercase">
                {t('Muscle Recovery Status')}
              </span>
              {orderedMuscles.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllMuscles((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#00E5FF] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{t(showAllMuscles ? 'Show less' : `Show all ${orderedMuscles.length}`)}</span>
                  {showAllMuscles ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-3">
              {visibleMuscles.map((item) => {
                const meta = statusMeta(item.status);
                const muscleLabel = isArabic ? muscleNameArabic(item.muscle) : MUSCLE_DISPLAY_NAMES[item.muscle];
                return (
                  <div key={item.muscle} className="space-y-1.5 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold text-[#F0F6FC] truncate">{muscleLabel}</span>
                      <span className="text-xs font-extrabold font-mono-num shrink-0" style={{ color: meta.color }}>
                        {item.recoveryPercent}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#1E2532] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${item.recoveryPercent}%`,
                          backgroundColor: meta.color,
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8B949E] truncate">
                      <span style={{ color: meta.color }} className="font-semibold">
                        {t(meta.labelKey)}
                      </span>
                      {item.setsLast7Days > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">
                            {item.setsLast7Days} {t('sets/7d')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Actionable Advice Feed */}
          <div className="relative mt-4 pt-2 border-t border-white/10 divide-y divide-white/10">
            {filteredAdvices.length === 0 ? (
              <p className="py-4 text-xs text-[#8B949E]">
                {t('No specific alerts in this category right now. Keep logging sessions consistently.')}
              </p>
            ) : (
              filteredAdvices.map((advice) => {
                const tone = toneMeta(advice.tone);
                return (
                  <div
                    key={advice.id}
                    className="py-3.5 first:pt-2 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#8B949E]">
                        <span className="font-bold" style={{ color: tone.color }}>
                          {t(tone.labelKey)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{advice.meta}</span>
                      </div>
                      <h3 className="text-sm font-bold text-[#F0F6FC]">{advice.title}</h3>
                      <p className="text-xs text-[#8B949E] leading-relaxed max-w-3xl">
                        {advice.summary}
                      </p>
                    </div>

                    {advice.action && (
                      <button
                        type="button"
                        onClick={() => {
                          if (advice.action?.exerciseId) {
                            onQuickStart(advice.action.exerciseId);
                          } else if (advice.action?.liftGoal) {
                            onStartLiftGoal(advice.action.liftGoal);
                          } else if (advice.action?.openSplits) {
                            onOpenSplits();
                          }
                        }}
                        className="self-start sm:self-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#19202D] border border-white/10 text-xs font-bold text-[#F0F6FC] hover:border-[#00E5FF]/50 hover:text-[#00E5FF] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>{advice.action.label}</span>
                        <ArrowUpRight className={`w-3.5 h-3.5 ${isRtl ? '-scale-x-100' : ''}`} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </section>
  );
};
