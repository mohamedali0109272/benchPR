import { HealthConnectAvailability, MiFitnessSyncPayload } from '../types/models';

declare global {
  interface Window {
    AndroidHealth?: {
      getAvailability: () => string;
      syncRecentData: (daysBack: number) => void;
    };
    __onHealthConnectResult?: (payloadJson: string | null, error: string | null) => void;
  }
}

let pendingSync: {
  resolve: (payload: MiFitnessSyncPayload) => void;
  reject: (err: Error) => void;
  timerId: number;
} | null = null;

if (typeof window !== 'undefined') {
  window.__onHealthConnectResult = (payloadJson, error) => {
    const pending = pendingSync;
    pendingSync = null;
    if (!pending) return;
    window.clearTimeout(pending.timerId);

    if (error) {
      pending.reject(new Error(error));
      return;
    }

    if (!payloadJson) {
      pending.reject(new Error('No data returned from Health Connect.'));
      return;
    }

    try {
      const parsed = JSON.parse(payloadJson) as MiFitnessSyncPayload;
      pending.resolve(parsed);
    } catch {
      pending.reject(new Error('Failed to parse Health Connect response.'));
    }
  };
}

export function getHealthConnectAvailability(): HealthConnectAvailability {
  if (typeof window === 'undefined' || !window.AndroidHealth) {
    return 'web_only';
  }
  try {
    const raw = window.AndroidHealth.getAvailability();
    if (
      raw === 'available' ||
      raw === 'needs_install' ||
      raw === 'needs_update' ||
      raw === 'unsupported'
    ) {
      return raw;
    }
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function syncFromHealthConnect(daysBack = 30): Promise<MiFitnessSyncPayload> {
  if (typeof window === 'undefined' || !window.AndroidHealth) {
    return Promise.reject(
      new Error('Health Connect is only available inside the PR TRACKER Android app.'),
    );
  }

  if (pendingSync) {
    window.clearTimeout(pendingSync.timerId);
    pendingSync.reject(new Error('Replaced by a newer sync request.'));
    pendingSync = null;
  }

  return new Promise<MiFitnessSyncPayload>((resolve, reject) => {
    const timerId = window.setTimeout(() => {
      if (pendingSync) {
        pendingSync = null;
        reject(new Error('Health Connect sync timed out. Please try again.'));
      }
    }, 90_000);

    pendingSync = { resolve, reject, timerId };
    try {
      window.AndroidHealth!.syncRecentData(daysBack);
    } catch (err) {
      window.clearTimeout(timerId);
      pendingSync = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
