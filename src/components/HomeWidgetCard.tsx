import React, { useState } from 'react';
import { CheckCircle2, LayoutGrid, Plus, RefreshCw, Smartphone } from 'lucide-react';
import { useWorkout } from '../context/WorkoutContext';
import { useI18n } from '../i18n/I18nContext';
import {
  isAndroidWidgetAvailable,
  isAndroidWidgetPinSupported,
  requestPinHomeWidget,
} from '../services/homeWidget';

export const HomeWidgetCard: React.FC = () => {
  const { homeWidgetSnapshot } = useWorkout();
  const { t } = useI18n();
  const [pinStatus, setPinStatus] = useState<'idle' | 'requested' | 'manual_only' | 'web_only'>('idle');

  const isAndroidWidget = isAndroidWidgetAvailable();
  const pinSupported = isAndroidWidgetPinSupported();

  const handleAddWidget = () => {
    const result = requestPinHomeWidget();
    setPinStatus(result);
  };

  const readinessText =
    homeWidgetSnapshot.readinessPercent >= 0
      ? `${homeWidgetSnapshot.readinessPercent}% ${t('Ready')} · ${t(
          `${homeWidgetSnapshot.totalWorkouts} Workouts`,
        )}`
      : t('Tap + Start to log a session');

  return (
    <section
      className="relative overflow-hidden rounded-2xl bg-[#131822]/90 border border-white/10 p-4 sm:p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] animate-enter space-y-4"
      style={{ animationDelay: '115ms' }}
    >
      <div className="pointer-events-none absolute -top-24 -end-20 w-56 h-56 rounded-full bg-[#FF2D55]/8 blur-3xl" />

      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[#FF6B8B]">
            <LayoutGrid className="w-4 h-4 shrink-0" />
            <span>{t('HOME SCREEN WIDGET')}</span>
          </div>
          <p className="mt-1 text-xs text-[#8B949E]">
            {t('Pin PR TRACKER to your phone home screen for instant lifts, readiness & biometrics')}
          </p>
        </div>

        {isAndroidWidget && (
          <button
            type="button"
            onClick={handleAddWidget}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#FF2D55] to-[#FF6B8B] text-[#080A0F] text-xs font-black inline-flex items-center justify-center gap-1.5 shadow-[0_6px_20px_rgba(255,45,85,0.3)] hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Add to Home Screen')}</span>
          </button>
        )}
      </div>

      {/* Live Preview mirroring the native Android AppWidget layout */}
      <div className="relative rounded-2xl bg-[#0D1119] border border-white/15 p-3.5 shadow-inner space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-black tracking-widest text-[#00E5FF]">
              PR TRACKER
            </div>
            <div className="text-[11px] font-bold text-[#00E676] truncate">
              {readinessText}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="w-8 h-7 rounded-lg bg-[#00E5FF]/15 border border-[#00E5FF]/35 flex items-center justify-center text-[#00E5FF]"
              aria-hidden="true"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </span>
            <span className="h-7 px-3 rounded-lg bg-[#FF2D55] text-[#080A0F] text-[11px] font-black inline-flex items-center">
              {`+ ${t('Start')}`}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-[#19202D] border border-white/10 px-2.5 py-2 text-center">
            <div className="text-[10px] font-extrabold text-[#FF6B8B] uppercase">
              {t('Bench')}
            </div>
            <div className="mt-0.5 text-sm font-black font-mono-num text-[#F0F6FC] truncate">
              {homeWidgetSnapshot.bestBench}
            </div>
          </div>

          <div className="rounded-xl bg-[#19202D] border border-white/10 px-2.5 py-2 text-center">
            <div className="text-[10px] font-extrabold text-[#00E5FF] uppercase">
              {t('Squat')}
            </div>
            <div className="mt-0.5 text-sm font-black font-mono-num text-[#F0F6FC] truncate">
              {homeWidgetSnapshot.bestSquat}
            </div>
          </div>

          <div className="rounded-xl bg-[#19202D] border border-white/10 px-2.5 py-2 text-center">
            <div className="text-[10px] font-extrabold text-[#B26BFF] uppercase">
              {t('Deadlift')}
            </div>
            <div className="mt-0.5 text-sm font-black font-mono-num text-[#F0F6FC] truncate">
              {homeWidgetSnapshot.bestDeadlift}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px] font-bold font-mono-num pt-0.5">
          <span className="text-[#B26BFF] truncate">
            {`${t('Sleep')} ${homeWidgetSnapshot.sleepText}`}
          </span>
          <span className="text-[#FF6B8B] truncate">
            {`${t('HR')} ${homeWidgetSnapshot.hrText}`}
          </span>
          <span className="text-[#00E676] truncate">
            {`${t('Steps')} ${homeWidgetSnapshot.stepsText}`}
          </span>
        </div>
      </div>

      {pinStatus === 'requested' && (
        <div className="relative flex items-start gap-2 text-xs font-semibold text-[#00E676]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{t('Confirm on your launcher prompt to place the PR TRACKER widget on your home screen.')}</p>
        </div>
      )}

      {((isAndroidWidget && (!pinSupported || pinStatus === 'manual_only')) || !isAndroidWidget) && (
        <div className="relative flex items-start gap-2 text-[11px] text-[#8B949E] leading-relaxed">
          <Smartphone className="w-3.5 h-3.5 text-[#00E5FF] shrink-0 mt-0.5" />
          <p>
            {isAndroidWidget
              ? t('To add manually: long-press an empty space on your phone home screen → Widgets → PR TRACKER.')
              : t('Open the PR TRACKER Android app to pin this live home screen widget, or long-press your home screen → Widgets → PR TRACKER.')}
          </p>
        </div>
      )}
    </section>
  );
};
