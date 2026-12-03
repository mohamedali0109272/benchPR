import { TrainingAdviceItem, TrainingAdviceReport } from '../data/TrainingAdvisor';
import { AdviceNotificationSettings, NotificationPermissionState } from '../types/models';

declare global {
  interface Window {
    AndroidNotify?: {
      getPermissionStatus: () => string;
      requestPermission: () => void;
      showNotification: (title: string, body: string) => boolean;
      syncSchedule: (
        title: string,
        body: string,
        hour: number,
        minute: number,
        enabled: boolean,
      ) => void;
    };
    __onNotificationPermissionResult?: (status: string) => void;
  }
}

let pendingPermissionRequest: {
  resolve: (state: NotificationPermissionState) => void;
  timerId: number;
} | null = null;

if (typeof window !== 'undefined') {
  window.__onNotificationPermissionResult = (status: string) => {
    const pending = pendingPermissionRequest;
    pendingPermissionRequest = null;
    if (!pending) return;
    window.clearTimeout(pending.timerId);
    if (status === 'granted' || status === 'denied' || status === 'default') {
      pending.resolve(status);
    } else {
      pending.resolve('denied');
    }
  };
}

export function isNativeAndroidNotifications(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidNotify);
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined') return 'unsupported';
  if (window.AndroidNotify) {
    try {
      const raw = window.AndroidNotify.getPermissionStatus();
      if (raw === 'granted' || raw === 'denied' || raw === 'default') return raw;
    } catch {
      return 'unsupported';
    }
  }
  if ('Notification' in window) {
    return window.Notification.permission;
  }
  return 'unsupported';
}

export async function requestAdviceNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';

  if (window.AndroidNotify) {
    const current = getNotificationPermissionState();
    if (current === 'granted') return 'granted';

    if (pendingPermissionRequest) {
      window.clearTimeout(pendingPermissionRequest.timerId);
      pendingPermissionRequest.resolve('default');
      pendingPermissionRequest = null;
    }

    return new Promise<NotificationPermissionState>((resolve) => {
      const timerId = window.setTimeout(() => {
        if (pendingPermissionRequest) {
          pendingPermissionRequest = null;
          resolve(getNotificationPermissionState());
        }
      }, 30_000);

      pendingPermissionRequest = { resolve, timerId };
      try {
        window.AndroidNotify!.requestPermission();
      } catch {
        window.clearTimeout(timerId);
        pendingPermissionRequest = null;
        resolve('denied');
      }
    });
  }

  if ('Notification' in window) {
    try {
      const res = await window.Notification.requestPermission();
      return res;
    } catch {
      return 'denied';
    }
  }

  return 'unsupported';
}

function pickTopAdvice(advices: TrainingAdviceItem[]): TrainingAdviceItem | null {
  if (advices.length === 0) return null;
  const caution = advices.find((a) => a.tone === 'caution');
  if (caution) return caution;
  const recoveryAction = advices.find((a) => a.category === 'recovery' && a.tone === 'action');
  if (recoveryAction) return recoveryAction;
  return advices[0];
}

export function formatAdviceNotificationContent(
  report: TrainingAdviceReport,
  isArabic: boolean,
): { title: string; body: string; key: string } {
  const top = pickTopAdvice(report.advices);
  if (report.hasData && top) {
    const title = isArabic
      ? `${report.overallReadinessPercent}% جاهزية · ${top.title}`
      : `${report.overallReadinessPercent}% Readiness · ${top.title}`;
    return {
      title,
      body: top.summary,
      key: `${top.id}:${report.overallReadinessPercent}:${top.title}`,
    };
  }

  return {
    title: isArabic ? 'PR TRACKER · نصيحة التدريب' : 'PR TRACKER · Training Check-In',
    body: isArabic
      ? 'سجّل تمرينك أو زامِن بيانات Mi Fitness للحصول على نصائح الاستشفاء والأداء عبر الإشعارات.'
      : 'Log a workout or sync Mi Fitness to get tailored recovery and training advice notifications.',
    key: 'default_checkin',
  };
}

export interface SendAdviceNotificationResult {
  sent: boolean;
  permission: NotificationPermissionState;
  title?: string;
  body?: string;
  reason?: 'permission_denied' | 'unsupported' | 'failed';
}

export async function dispatchAdviceNotification(
  report: TrainingAdviceReport,
  isArabic: boolean,
  options: { requestIfNeeded?: boolean } = {},
): Promise<SendAdviceNotificationResult> {
  let perm = getNotificationPermissionState();
  if (perm === 'default' && options.requestIfNeeded) {
    perm = await requestAdviceNotificationPermission();
  }
  if (perm === 'unsupported') {
    return { sent: false, permission: perm, reason: 'unsupported' };
  }
  if (perm !== 'granted') {
    return { sent: false, permission: perm, reason: 'permission_denied' };
  }

  const { title, body } = formatAdviceNotificationContent(report, isArabic);

  if (typeof window !== 'undefined' && window.AndroidNotify) {
    try {
      const ok = window.AndroidNotify.showNotification(title, body);
      return ok
        ? { sent: true, permission: perm, title, body }
        : { sent: false, permission: perm, reason: 'failed' };
    } catch {
      return { sent: false, permission: perm, reason: 'failed' };
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const notification = new window.Notification(title, {
        body,
        icon: '/icon.svg',
        tag: 'benchpr-training-advice',
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      return { sent: true, permission: perm, title, body };
    } catch {
      return { sent: false, permission: perm, reason: 'failed' };
    }
  }

  return { sent: false, permission: 'unsupported', reason: 'unsupported' };
}

export function parseDailyTimeHHMM(timeStr: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr);
  if (!match) return { hour: 9, minute: 0 };
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function syncScheduledAdviceNotification(
  report: TrainingAdviceReport,
  settings: AdviceNotificationSettings,
  isArabic: boolean,
): void {
  if (typeof window === 'undefined' || !window.AndroidNotify) return;
  const { title, body } = formatAdviceNotificationContent(report, isArabic);
  const { hour, minute } = parseDailyTimeHHMM(settings.dailyReminderTime);
  const scheduleActive = settings.enabled && settings.dailyReminderEnabled;
  try {
    window.AndroidNotify.syncSchedule(title, body, hour, minute, scheduleActive);
  } catch {
    // Ignore bridge invocation failure
  }
}

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
