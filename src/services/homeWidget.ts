export type HomeWidgetAction = 'open_home' | 'quick_start';

export interface HomeWidgetSnapshot {
  bestBench: string;
  bestSquat: string;
  bestDeadlift: string;
  readinessPercent: number;
  totalWorkouts: number;
  sleepText: string;
  hrText: string;
  stepsText: string;
  isArabic: boolean;
}

declare global {
  interface Window {
    AndroidWidget?: {
      isAvailable: () => boolean;
      isPinSupported: () => boolean;
      requestAddToHomeScreen: () => boolean;
      updateWidgetData: (payloadJson: string) => void;
    };
    __onWidgetAction?: (action: string) => void;
  }
}

const widgetActionListeners = new Set<(action: HomeWidgetAction) => void>();
let queuedWidgetAction: HomeWidgetAction | null = null;

if (typeof window !== 'undefined') {
  window.__onWidgetAction = (rawAction: string) => {
    const action: HomeWidgetAction = rawAction === 'quick_start' ? 'quick_start' : 'open_home';
    if (widgetActionListeners.size === 0) {
      queuedWidgetAction = action;
      return;
    }
    for (const listener of widgetActionListeners) {
      try {
        listener(action);
      } catch {
        // Ignore listener errors
      }
    }
  };
}

export function isAndroidWidgetAvailable(): boolean {
  if (typeof window === 'undefined' || !window.AndroidWidget) return false;
  try {
    return Boolean(window.AndroidWidget.isAvailable());
  } catch {
    return false;
  }
}

export function isAndroidWidgetPinSupported(): boolean {
  if (typeof window === 'undefined' || !window.AndroidWidget?.isPinSupported) return false;
  try {
    return Boolean(window.AndroidWidget.isPinSupported());
  } catch {
    return false;
  }
}

export function requestPinHomeWidget(): 'requested' | 'manual_only' | 'web_only' {
  if (!isAndroidWidgetAvailable() || !window.AndroidWidget) {
    return 'web_only';
  }
  try {
    const ok = window.AndroidWidget.requestAddToHomeScreen();
    return ok ? 'requested' : 'manual_only';
  } catch {
    return 'manual_only';
  }
}

export function pushWidgetSnapshot(snapshot: HomeWidgetSnapshot): void {
  if (typeof window === 'undefined' || !window.AndroidWidget?.updateWidgetData) return;
  try {
    window.AndroidWidget.updateWidgetData(JSON.stringify(snapshot));
  } catch {
    // Ignore native serialization errors
  }
}

export function subscribeWidgetAction(cb: (action: HomeWidgetAction) => void): () => void {
  widgetActionListeners.add(cb);
  if (queuedWidgetAction) {
    const pending = queuedWidgetAction;
    queuedWidgetAction = null;
    try {
      cb(pending);
    } catch {
      // Ignore listener errors
    }
  }
  return () => {
    widgetActionListeners.delete(cb);
  };
}
