import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Footprints,
  Flame,
  HeartPulse,
  Moon,
  RefreshCw,
  Scale,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { useWorkout } from '../context/WorkoutContext';
import { formatPlainWeight, RankingEngine } from '../data/RankingEngine';
import { useI18n } from '../i18n/I18nContext';
import { DailyHealthMetric } from '../types/models';

interface MiFitnessSummaryCardProps {
  variant?: 'dashboard' | 'settings';
}

function findLatestField(
  metrics: DailyHealthMetric[],
  picker: (m: DailyHealthMetric) => number | undefined,
): { value: number; date: string; metric: DailyHealthMetric } | null {
  for (const m of metrics) {
    const val = picker(m);
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return { value: val, date: m.date, metric: m };
    }
  }
  return null;
}

export const MiFitnessSummaryCard: React.FC<MiFitnessSummaryCardProps> = ({
  variant = 'dashboard',
}) => {
  const {
    healthMetrics,
    healthConnectAvailability,
    lastMiFitnessSyncAt,
    lastMiFitnessSyncSource,
    miFitnessSyncing,
    miFitnessError,
    lastImportSummary,
    importMiFitnessFiles,
    syncHealthConnect,
    clearMiFitnessError,
    bodyweightKg,
    weightUnit,
  } = useWorkout();
  const { t, locale } = useI18n();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [summaryDismissedAt, setSummaryDismissedAt] = useState<number | null>(null);

  const isAndroidBridge = healthConnectAvailability !== 'web_only';

  const latestSleep = useMemo(
    () => findLatestField(healthMetrics, (m) => m.sleepMinutes),
    [healthMetrics],
  );
  const latestRhr = useMemo(
    () => findLatestField(healthMetrics, (m) => m.restingHeartRate),
    [healthMetrics],
  );
  const latestSteps = useMemo(
    () => findLatestField(healthMetrics, (m) => m.steps),
    [healthMetrics],
  );
  const latestCalories = useMemo(
    () => findLatestField(healthMetrics, (m) => m.activeCalories),
    [healthMetrics],
  );

  const baselineRhr = useMemo(() => {
    const values = healthMetrics
      .slice(0, 14)
      .map((m) => m.restingHeartRate)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    if (values.length < 3) return null;
    return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
  }, [healthMetrics]);

  const hasAnyMetrics =
    latestSleep !== null ||
    latestRhr !== null ||
    latestSteps !== null ||
    latestCalories !== null;

  const formattedSyncTime = useMemo(() => {
    if (!lastMiFitnessSyncAt) return null;
    try {
      return new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(lastMiFitnessSyncAt));
    } catch {
      return new Date(lastMiFitnessSyncAt).toLocaleString();
    }
  }, [lastMiFitnessSyncAt, locale]);

  const formatMetricDate = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
        new Date(y, m - 1, d),
      );
    } catch {
      return dateStr;
    }
  };

  const formatSleepText = (totalMinutes: number) => {
    const hrs = Math.floor(totalMinutes / 60);
    const mins = Math.round(totalMinutes % 60);
    if (hrs <= 0) return `${mins}${t('m')}`;
    if (mins === 0) return `${hrs}${t('h')}`;
    return `${hrs}${t('h')} ${mins}${t('m')}`;
  };

  const displayBodyweight = useMemo(() => {
    const val =
      weightUnit === 'lbs'
        ? RankingEngine.fromKg(bodyweightKg, 'lbs')
        : bodyweightKg;
    return formatPlainWeight(Math.round(val * 10) / 10);
  }, [bodyweightKg, weightUnit]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setSummaryDismissedAt(null);
    try {
      await importMiFitnessFiles(files);
    } catch {
      // Error surfaced via miFitnessError in context
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleHealthConnectClick = async () => {
    setSummaryDismissedAt(null);
    try {
      await syncHealthConnect(30);
    } catch {
      // Error surfaced via miFitnessError in context
    }
  };

  const sourceLabel =
    lastMiFitnessSyncSource === 'health_connect'
      ? t('Health Connect')
      : lastMiFitnessSyncSource === 'mi_fitness_csv'
        ? t('Mi Fitness CSV')
        : null;

  const showImportBanner =
    lastImportSummary !== null && lastImportSummary.syncedAt !== summaryDismissedAt;

  const hcStatusLabel =
    healthConnectAvailability === 'available'
      ? t('Connected & ready')
      : healthConnectAvailability === 'needs_install'
        ? t('Health Connect app required')
        : healthConnectAvailability === 'needs_update'
          ? t('Health Connect update required')
          : healthConnectAvailability === 'web_only'
            ? t('Available in Android app')
            : t('Not supported on this device');

  return (
    <section
      className="relative overflow-hidden rounded-2xl bg-[#131822]/90 border border-white/10 p-4 sm:p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] animate-enter"
      style={{ animationDelay: variant === 'dashboard' ? '100ms' : '105ms' }}
    >
      <div className="pointer-events-none absolute -top-24 -end-20 w-60 h-60 rounded-full bg-[#00E5FF]/8 blur-3xl" />

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.zip,text/csv,application/zip,application/x-zip-compressed"
        multiple
        onChange={handleFileChange}
        className="hidden"
        aria-label={t('Import Mi Fitness CSV or ZIP files')}
      />

      {/* Header Row */}
      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[#00E5FF]">
            <Activity className="w-4 h-4 shrink-0" />
            <span>
              {variant === 'settings' ? t('MI FITNESS & HEALTH SYNC') : t('MI FITNESS')}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#8B949E]">
            {sourceLabel && formattedSyncTime ? (
              <>
                <span className="text-[#C9D1D9] font-semibold">{sourceLabel}</span>
                <span aria-hidden="true"> · </span>
                <span>
                  {t('Last synced')} {formattedSyncTime}
                </span>
              </>
            ) : (
              t('Sleep, heart rate, steps, cardio logs & bodyweight')
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAndroidBridge && (
            <button
              type="button"
              onClick={handleHealthConnectClick}
              disabled={miFitnessSyncing}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-xs font-bold text-[#00E5FF] inline-flex items-center gap-1.5 hover:bg-[#00E5FF]/25 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${miFitnessSyncing ? 'animate-spin' : ''}`} />
              <span>
                {miFitnessSyncing
                  ? t('Syncing...')
                  : healthConnectAvailability === 'needs_install'
                    ? t('Install Health Connect')
                    : t('Sync Health Connect')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={miFitnessSyncing}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-[#19202D] border border-white/15 text-xs font-bold text-[#F0F6FC] inline-flex items-center gap-1.5 hover:border-[#00E5FF]/50 hover:text-[#00E5FF] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {miFitnessSyncing && !isAndroidBridge ? t('Importing...') : t('Import CSV / ZIP')}
            </span>
          </button>
        </div>
      </div>

      {/* Inline Error Message */}
      {miFitnessError && (
        <div className="relative mt-3.5 pt-3 border-t border-white/10 flex items-start justify-between gap-3 text-xs text-[#FF6B8B]">
          <p className="leading-relaxed font-medium">{miFitnessError}</p>
          <button
            type="button"
            onClick={clearMiFitnessError}
            aria-label={t('Close')}
            className="p-1.5 rounded-lg text-[#8B949E] hover:text-[#F0F6FC] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Inline Import Summary Feedback */}
      {showImportBanner && lastImportSummary && (
        <div className="relative mt-3.5 pt-3 border-t border-white/10 flex items-start justify-between gap-3 text-xs text-[#00E676]">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-relaxed font-semibold">
              {`${t('Synced')} ${lastImportSummary.daysImported} ${t(
                lastImportSummary.daysImported === 1 ? 'day' : 'days',
              )}`}
              {lastImportSummary.cardioAdded + lastImportSummary.cardioUpdated > 0 &&
                ` · ${lastImportSummary.cardioAdded + lastImportSummary.cardioUpdated} ${t(
                  'cardio sessions',
                )}`}
              {lastImportSummary.syncedBodyweightKg !== null &&
                ` · ${t('Bodyweight')}: ${formatPlainWeight(
                  weightUnit === 'lbs'
                    ? Math.round(
                        RankingEngine.fromKg(lastImportSummary.syncedBodyweightKg, 'lbs') * 10,
                      ) / 10
                    : lastImportSummary.syncedBodyweightKg,
                )} ${t(weightUnit)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSummaryDismissedAt(lastImportSummary.syncedAt)}
            aria-label={t('Close')}
            className="p-1.5 rounded-lg text-[#8B949E] hover:text-[#F0F6FC] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Settings-specific status & export instructions */}
      {variant === 'settings' && (
        <div className="relative mt-4 pt-3.5 border-t border-white/10 space-y-2 text-xs text-[#8B949E]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#C9D1D9]">
              <Smartphone className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>{t('Health Connect')}</span>
            </span>
            <span className="font-semibold text-[#00E5FF]">{hcStatusLabel}</span>
          </div>
          <p className="text-[11px] leading-relaxed">
            {t(
              'To export from Mi Fitness: Xiaomi Account → Privacy → Manage your data → Export Mi Fitness data (.zip or .csv), then import above.',
            )}
          </p>
        </div>
      )}

      {/* Populated Metrics Strip OR Empty Onboarding State */}
      {hasAnyMetrics ? (
        <div className="relative mt-4 pt-4 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-4">
          {/* Sleep */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B949E]">
              <Moon className="w-3.5 h-3.5 text-[#B26BFF] shrink-0" />
              <span className="truncate">{t('Sleep')}</span>
            </div>
            <div className="text-lg font-black font-mono-num text-[#F0F6FC] leading-tight">
              {latestSleep ? formatSleepText(latestSleep.value) : '—'}
            </div>
            <div className="text-[11px] text-[#6E7681] truncate">
              {latestSleep
                ? typeof latestSleep.metric.deepSleepMinutes === 'number' &&
                  latestSleep.metric.deepSleepMinutes > 0
                  ? `${t('Deep')} ${formatSleepText(latestSleep.metric.deepSleepMinutes)} · ${formatMetricDate(latestSleep.date)}`
                  : formatMetricDate(latestSleep.date)
                : t('No data yet')}
            </div>
          </div>

          {/* Resting HR */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B949E]">
              <HeartPulse className="w-3.5 h-3.5 text-[#FF2D55] shrink-0" />
              <span className="truncate">{t('Resting HR')}</span>
            </div>
            <div className="text-lg font-black font-mono-num text-[#F0F6FC] leading-tight">
              {latestRhr ? `${latestRhr.value} ${t('bpm')}` : '—'}
            </div>
            <div className="text-[11px] text-[#6E7681] truncate font-mono-num">
              {latestRhr
                ? baselineRhr !== null
                  ? `${t('14d avg')} ${baselineRhr} ${t('bpm')}`
                  : formatMetricDate(latestRhr.date)
                : t('No data yet')}
            </div>
          </div>

          {/* Steps */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B949E]">
              <Footprints className="w-3.5 h-3.5 text-[#00E676] shrink-0" />
              <span className="truncate">{t('Steps')}</span>
            </div>
            <div className="text-lg font-black font-mono-num text-[#F0F6FC] leading-tight">
              {latestSteps ? latestSteps.value.toLocaleString() : '—'}
            </div>
            <div className="text-[11px] text-[#6E7681] truncate">
              {latestSteps ? formatMetricDate(latestSteps.date) : t('No data yet')}
            </div>
          </div>

          {/* Active Calories */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B949E]">
              <Flame className="w-3.5 h-3.5 text-[#FF9E40] shrink-0" />
              <span className="truncate">{t('Active Calories')}</span>
            </div>
            <div className="text-lg font-black font-mono-num text-[#F0F6FC] leading-tight">
              {latestCalories ? `${latestCalories.value.toLocaleString()} ${t('kcal')}` : '—'}
            </div>
            <div className="text-[11px] text-[#6E7681] truncate">
              {latestCalories ? formatMetricDate(latestCalories.date) : t('No data yet')}
            </div>
          </div>

          {/* Bodyweight (Auto-Synced into Muscle Ranks) */}
          <div className="min-w-0 space-y-1 col-span-2 sm:col-span-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B949E]">
              <Scale className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
              <span className="truncate">{t('Bodyweight')}</span>
            </div>
            <div className="text-lg font-black font-mono-num text-[#F0F6FC] leading-tight">
              {`${displayBodyweight} ${t(weightUnit)}`}
            </div>
            <div className="text-[11px] text-[#6E7681] truncate">
              {t('Used for Muscle Ranks')}
            </div>
          </div>
        </div>
      ) : (
        variant === 'dashboard' && (
          <div className="relative mt-4 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#C9D1D9]">
                {t('Connect Mi Fitness to enhance recovery & rankings')}
              </p>
              <p className="text-[11px] text-[#8B949E] max-w-2xl leading-relaxed">
                {isAndroidBridge
                  ? t(
                      'Sync sleep, resting heart rate, steps, cardio sessions, and bodyweight directly from Health Connect or import your Xiaomi CSV / ZIP export.',
                    )
                  : t(
                      'Import your Xiaomi Mi Fitness CSV / ZIP export here, or open the PR TRACKER Android app to sync automatically via Health Connect.',
                    )}
              </p>
            </div>
          </div>
        )
      )}
    </section>
  );
};
