import {
  HealthConnectAvailability,
  HealthConnectPermissionStatus,
  MiFitnessSyncPayload,
} from '../types/models';

declare global {
  interface Window {
    AndroidHealth?: {
      getAvailability: () => string;
      requestPermissionStatus?: () => void;
      requestPermissions?: () => void;
      syncRecentData: (daysBack: number) => void;
      syncRecentDataSilent?: (daysBack: number) => void;
      openSettings?: () => boolean;
    };
    __onHealthConnectResult?: (payloadJson: string | null, error: string | null) => void;
    __onHealthConnectPermissionsResult?: (statusJson: string | null, error: string | null) => void;
    __onHealthConnectResume?: () => void;
  }
}

let pendingSync: {
  resolve: (payload: MiFitnessSyncPayload) => void;
  reject: (err: Error) => void;
  timerId: number;
} | null = null;

let pendingPermissionRequest: {
  resolve: (status: HealthConnectPermissionStatus) => void;
  reject: (err: Error) => void;
  timerId: number;
} | null = null;

const resumeListeners = new Set<() => void>();

function normalizeAvailability(raw: string | undefined): HealthConnectAvailability {
  if (
    raw === 'available' ||
    raw === 'needs_install' ||
    raw === 'needs_update' ||
    raw === 'unsupported'
  ) {
    return raw;
  }
  return 'unsupported';
}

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

  window.__onHealthConnectPermissionsResult = (statusJson, error) => {
    const pending = pendingPermissionRequest;
    pendingPermissionRequest = null;
    if (!pending) return;
    window.clearTimeout(pending.timerId);

    if (error) {
      pending.reject(new Error(error));
      return;
    }

    if (!statusJson) {
      pending.reject(new Error('No permission status returned from Health Connect.'));
      return;
    }

    try {
      const parsed = JSON.parse(statusJson) as HealthConnectPermissionStatus;
      pending.resolve(parsed);
    } catch {
      pending.reject(new Error('Failed to parse Health Connect permission status.'));
    }
  };

  window.__onHealthConnectResume = () => {
    for (const listener of resumeListeners) {
      try {
        listener();
      } catch {
        // Ignore listener exceptions
      }
    }
  };
}

export function getHealthConnectAvailability(): HealthConnectAvailability {
  if (typeof window === 'undefined' || !window.AndroidHealth) {
    return 'web_only';
  }
  try {
    return normalizeAvailability(window.AndroidHealth.getAvailability());
  } catch {
    return 'unsupported';
  }
}

function defaultUnavailablePermissionStatus(
  availability: HealthConnectAvailability,
): HealthConnectPermissionStatus {
  return {
    availability,
    grantedCount: 0,
    totalCount: 7,
    allGranted: false,
    hasCorePermissions: false,
    grantedTypes: [],
  };
}

function awaitPermissionBridge(invoker: () => void): Promise<HealthConnectPermissionStatus> {
  const availability = getHealthConnectAvailability();
  if (availability === 'web_only' || !window.AndroidHealth) {
    return Promise.resolve(defaultUnavailablePermissionStatus(availability));
  }

  if (pendingPermissionRequest) {
    window.clearTimeout(pendingPermissionRequest.timerId);
    pendingPermissionRequest.reject(new Error('Replaced by a newer permission check.'));
    pendingPermissionRequest = null;
  }

  return new Promise<HealthConnectPermissionStatus>((resolve, reject) => {
    const timerId = window.setTimeout(() => {
      if (pendingPermissionRequest) {
        pendingPermissionRequest = null;
        reject(new Error('Health Connect permission check timed out.'));
      }
    }, 60_000);

    pendingPermissionRequest = { resolve, reject, timerId };
    try {
      invoker();
    } catch (err) {
      window.clearTimeout(timerId);
      pendingPermissionRequest = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function getHealthConnectPermissionStatus(): Promise<HealthConnectPermissionStatus> {
  const availability = getHealthConnectAvailability();
  if (availability !== 'available' || !window.AndroidHealth?.requestPermissionStatus) {
    return Promise.resolve(defaultUnavailablePermissionStatus(availability));
  }
  return awaitPermissionBridge(() => {
    window.AndroidHealth!.requestPermissionStatus!();
  });
}

export function requestHealthConnectPermissions(): Promise<HealthConnectPermissionStatus> {
  if (typeof window === 'undefined' || !window.AndroidHealth) {
    return Promise.reject(
      new Error('Health Connect is only available inside the PR TRACKER Android app.'),
    );
  }
  if (!window.AndroidHealth.requestPermissions) {
    return Promise.reject(
      new Error('Health Connect permission prompt requires a newer Android app build.'),
    );
  }
  return awaitPermissionBridge(() => {
    window.AndroidHealth!.requestPermissions!();
  });
}

export function openHealthConnectSettings(): boolean {
  if (typeof window === 'undefined' || !window.AndroidHealth?.openSettings) {
    return false;
  }
  try {
    return Boolean(window.AndroidHealth.openSettings());
  } catch {
    return false;
  }
}

export function subscribeHealthConnectResume(cb: () => void): () => void {
  resumeListeners.add(cb);
  return () => {
    resumeListeners.delete(cb);
  };
}

export function syncFromHealthConnect(
  daysBack = 30,
  options: { silent?: boolean } = {},
): Promise<MiFitnessSyncPayload> {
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
      if (options.silent && window.AndroidHealth!.syncRecentDataSilent) {
        window.AndroidHealth!.syncRecentDataSilent(daysBack);
      } else {
        window.AndroidHealth!.syncRecentData(daysBack);
      }
    } catch (err) {
      window.clearTimeout(timerId);
      pendingSync = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
