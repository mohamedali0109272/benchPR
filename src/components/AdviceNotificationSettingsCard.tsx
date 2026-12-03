import React, { useState } from 'react';
import { Bell, BellRing, CheckCircle2, Clock, Send } from 'lucide-react';
import { useWorkout } from '../context/WorkoutContext';
import { useI18n } from '../i18n/I18nContext';
import { isNativeAndroidNotifications } from '../services/notifications';

export const AdviceNotificationSettingsCard: React.FC = () => {
  const {
    notificationPermission,
    adviceNotificationSettings,
    updateAdviceNotificationSettings,
    sendAdviceNotificationNow,
  } = useWorkout();
  const { t } = useI18n();

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const isNative = isNativeAndroidNotifications();

  const handleToggleMaster = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const nextEnabled = !adviceNotificationSettings.enabled;
      const perm = await updateAdviceNotificationSettings({ enabled: nextEnabled });
      if (nextEnabled) {
        if (perm === 'granted') {
          setFeedback({ tone: 'success', text: t('Advice notifications enabled.') });
        } else if (perm === 'unsupported') {
          setFeedback({
            tone: 'error',
            text: t('Notifications are not supported on this device or browser.'),
          });
        } else {
          setFeedback({
            tone: 'error',
            text: t(
              'Notification permission was denied. Allow notifications in system or browser settings.',
            ),
          });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendNow = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await sendAdviceNotificationNow();
      if (res.sent) {
        setFeedback({
          tone: 'success',
          text: res.title ? `${t('Sent')}: ${res.title}` : t('Advice notification sent!'),
        });
      } else if (res.reason === 'unsupported') {
        setFeedback({
          tone: 'error',
          text: t('Notifications are not supported on this device or browser.'),
        });
      } else {
        setFeedback({
          tone: 'error',
          text: t(
            'Notification permission was denied. Allow notifications in system or browser settings.',
          ),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    notificationPermission === 'granted'
      ? t('Allowed')
      : notificationPermission === 'denied'
        ? t('Blocked')
        : notificationPermission === 'unsupported'
          ? t('Unavailable')
          : t('Not asked yet');

  const statusColor =
    notificationPermission === 'granted'
      ? '#00E676'
      : notificationPermission === 'denied'
        ? '#FF6B8B'
        : '#8B949E';

  return (
    <section
      className="rounded-2xl bg-[#131822]/90 border border-white/10 p-5 space-y-4 animate-enter"
      style={{ animationDelay: '100ms' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-extrabold tracking-widest text-[#00E676]">
            <BellRing className="w-4 h-4 shrink-0" />
            <span>{t('ADVICE NOTIFICATIONS')}</span>
          </div>
          <p className="mt-1 text-xs text-[#8B949E]">
            {t('Get recovery readiness, fatigue alerts, and next-lift advice as notifications')}
          </p>
        </div>

        <span className="text-[11px] font-bold" style={{ color: statusColor }}>
          {`${t('Permission')}: ${statusText}`}
        </span>
      </div>

      {feedback && (
        <div
          className={`pt-3 border-t border-white/10 flex items-start gap-2 text-xs font-medium ${
            feedback.tone === 'success' ? 'text-[#00E676]' : 'text-[#FF6B8B]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{feedback.text}</p>
        </div>
      )}

      <div className="space-y-4 pt-1 border-t border-white/10">
        {/* Master Enable Toggle */}
        <div className="flex items-center justify-between gap-4 pt-3">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[#F0F6FC]">{t('Enable Advice Alerts')}</span>
            <p className="text-[11px] text-[#8B949E]">
              {isNative
                ? t('Deliver native Android recovery and training notifications')
                : t('Deliver browser notifications while PR TRACKER is open')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={adviceNotificationSettings.enabled}
            aria-label={t('Enable Advice Alerts')}
            disabled={busy}
            onClick={handleToggleMaster}
            className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-60 ${
              adviceNotificationSettings.enabled
                ? 'bg-[#00E676]'
                : 'bg-[#19202D] border border-white/15'
            }`}
          >
            <span
              className={`absolute top-1 start-1 w-5 h-5 rounded-full bg-[#080A0F] transition-transform ${
                adviceNotificationSettings.enabled
                  ? 'translate-x-5 rtl:-translate-x-5'
                  : 'translate-x-0 bg-[#8B949E]'
              }`}
            />
          </button>
        </div>

        <hr className="border-white/10" />

        {/* After Workout / Mi Fitness Sync Trigger */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[#F0F6FC]">
              {t('After Workout & Mi Fitness Sync')}
            </span>
            <p className="text-[11px] text-[#8B949E]">
              {t('Send updated recovery and performance advice right after saving a session or syncing health data')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={adviceNotificationSettings.notifyAfterWorkout}
            aria-label={t('After Workout & Mi Fitness Sync')}
            disabled={busy || !adviceNotificationSettings.enabled}
            onClick={() =>
              void updateAdviceNotificationSettings({
                notifyAfterWorkout: !adviceNotificationSettings.notifyAfterWorkout,
              })
            }
            className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-45 ${
              adviceNotificationSettings.notifyAfterWorkout && adviceNotificationSettings.enabled
                ? 'bg-[#00E5FF]'
                : 'bg-[#19202D] border border-white/15'
            }`}
          >
            <span
              className={`absolute top-1 start-1 w-5 h-5 rounded-full transition-transform ${
                adviceNotificationSettings.notifyAfterWorkout && adviceNotificationSettings.enabled
                  ? 'translate-x-5 rtl:-translate-x-5 bg-[#080A0F]'
                  : 'translate-x-0 bg-[#8B949E]'
              }`}
            />
          </button>
        </div>

        <hr className="border-white/10" />

        {/* Daily Check-In Reminder + Time Picker */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="text-xs font-bold text-[#F0F6FC]">
                {t('Daily Readiness Check-In')}
              </span>
              <p className="text-[11px] text-[#8B949E]">
                {t('Receive your top daily advice notification at a scheduled time')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={adviceNotificationSettings.dailyReminderEnabled}
              aria-label={t('Daily Readiness Check-In')}
              disabled={busy || !adviceNotificationSettings.enabled}
              onClick={() =>
                void updateAdviceNotificationSettings({
                  dailyReminderEnabled: !adviceNotificationSettings.dailyReminderEnabled,
                })
              }
              className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-45 ${
                adviceNotificationSettings.dailyReminderEnabled &&
                adviceNotificationSettings.enabled
                  ? 'bg-[#00E5FF]'
                  : 'bg-[#19202D] border border-white/15'
              }`}
            >
              <span
                className={`absolute top-1 start-1 w-5 h-5 rounded-full transition-transform ${
                  adviceNotificationSettings.dailyReminderEnabled &&
                  adviceNotificationSettings.enabled
                    ? 'translate-x-5 rtl:-translate-x-5 bg-[#080A0F]'
                    : 'translate-x-0 bg-[#8B949E]'
                }`}
              />
            </button>
          </div>

          {adviceNotificationSettings.dailyReminderEnabled && (
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="advice-reminder-time"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C9D1D9]"
              >
                <Clock className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>{t('Reminder Time')}</span>
              </label>
              <input
                id="advice-reminder-time"
                type="time"
                value={adviceNotificationSettings.dailyReminderTime}
                disabled={busy || !adviceNotificationSettings.enabled}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(val)) {
                    void updateAdviceNotificationSettings({ dailyReminderTime: val });
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-[#19202D] border border-white/10 text-xs font-mono-num text-[#F0F6FC] focus:outline-none focus:border-[#00E5FF] disabled:opacity-50"
              />
            </div>
          )}
        </div>

        <hr className="border-white/10" />

        {/* Send Immediate Advice Notification Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[#F0F6FC]">{t('Instant Advice Alert')}</span>
            <p className="text-[11px] text-[#8B949E]">
              {t('Send your current top recovery or training advice as a notification now')}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleSendNow}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-[#19202D] border border-white/15 text-xs font-bold text-[#F0F6FC] inline-flex items-center gap-1.5 hover:border-[#00E676]/50 hover:text-[#00E676] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {adviceNotificationSettings.enabled ? (
              <Send className="w-3.5 h-3.5" />
            ) : (
              <Bell className="w-3.5 h-3.5" />
            )}
            <span>{t('Send Advice Now')}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
