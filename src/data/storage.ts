import { DEFAULT_BODYWEIGHT_KG, RankingEngine } from '../data/RankingEngine';
import { forBrowserLanguage, languageFromCode } from '../i18n/AppLanguage';
import {
  AppLanguage,
  DailyHealthMetric,
  ExerciseSetLogEntity,
  HealthDataSource,
  ImportedCardioWorkout,
  LastLift,
  WeightUnit,
  WorkoutLogEntity,
  WorkoutWithSets,
} from '../types/models';

const PREFS_KEY = 'benchpr_prefs_v1';
const WORKOUTS_KEY = 'benchpr_workouts_v1';
const CUSTOM_ACCESSORIES_KEY = 'benchpr_custom_accessories_v1';
const HEALTH_METRICS_KEY = 'benchpr_health_metrics_v1';

export interface StoredPreferences {
  target1RM: number;
  targetSquat1RM: number;
  targetDeadlift1RM: number;
  weightUnit: WeightUnit;
  bodyweightKg: number;
  bodyweightUpdatedAt: number | null;
  lastMiFitnessSyncAt: number | null;
  lastMiFitnessSyncSource: HealthDataSource | null;
  adviceNotificationsEnabled: boolean;
  adviceNotifyAfterWorkout: boolean;
  adviceDailyReminderEnabled: boolean;
  adviceDailyReminderTime: string;
  lastAdviceNotificationDate: string | null;
  languageCode: string | null;
}

const DEFAULT_PREFS: StoredPreferences = {
  target1RM: 100.0,
  targetSquat1RM: 140.0,
  targetDeadlift1RM: 180.0,
  weightUnit: 'kg',
  bodyweightKg: DEFAULT_BODYWEIGHT_KG,
  bodyweightUpdatedAt: null,
  lastMiFitnessSyncAt: null,
  lastMiFitnessSyncSource: null,
  adviceNotificationsEnabled: false,
  adviceNotifyAfterWorkout: true,
  adviceDailyReminderEnabled: true,
  adviceDailyReminderTime: '09:00',
  lastAdviceNotificationDate: null,
  languageCode: null,
};

function isValidTimeHHMM(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

export function loadPreferences(): StoredPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<StoredPreferences>;
    return {
      target1RM: typeof parsed.target1RM === 'number' && parsed.target1RM > 0 ? parsed.target1RM : 100.0,
      targetSquat1RM:
        typeof parsed.targetSquat1RM === 'number' && parsed.targetSquat1RM > 0 ? parsed.targetSquat1RM : 140.0,
      targetDeadlift1RM:
        typeof parsed.targetDeadlift1RM === 'number' && parsed.targetDeadlift1RM > 0
          ? parsed.targetDeadlift1RM
          : 180.0,
      weightUnit: parsed.weightUnit === 'lbs' ? 'lbs' : 'kg',
      bodyweightKg:
        typeof parsed.bodyweightKg === 'number' && parsed.bodyweightKg >= 20 && parsed.bodyweightKg <= 400
          ? parsed.bodyweightKg
          : DEFAULT_BODYWEIGHT_KG,
      bodyweightUpdatedAt:
        typeof parsed.bodyweightUpdatedAt === 'number' && parsed.bodyweightUpdatedAt >= 0
          ? parsed.bodyweightUpdatedAt
          : null,
      lastMiFitnessSyncAt:
        typeof parsed.lastMiFitnessSyncAt === 'number' && parsed.lastMiFitnessSyncAt >= 0
          ? parsed.lastMiFitnessSyncAt
          : null,
      lastMiFitnessSyncSource:
        parsed.lastMiFitnessSyncSource === 'health_connect' || parsed.lastMiFitnessSyncSource === 'mi_fitness_csv'
          ? parsed.lastMiFitnessSyncSource
          : null,
      adviceNotificationsEnabled: Boolean(parsed.adviceNotificationsEnabled),
      adviceNotifyAfterWorkout:
        typeof parsed.adviceNotifyAfterWorkout === 'boolean' ? parsed.adviceNotifyAfterWorkout : true,
      adviceDailyReminderEnabled:
        typeof parsed.adviceDailyReminderEnabled === 'boolean' ? parsed.adviceDailyReminderEnabled : true,
      adviceDailyReminderTime: isValidTimeHHMM(parsed.adviceDailyReminderTime)
        ? parsed.adviceDailyReminderTime
        : '09:00',
      lastAdviceNotificationDate:
        typeof parsed.lastAdviceNotificationDate === 'string' ? parsed.lastAdviceNotificationDate : null,
      languageCode: typeof parsed.languageCode === 'string' ? parsed.languageCode : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: StoredPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

export function resolveLanguage(languageCode: string | null): AppLanguage {
  return languageCode ? languageFromCode(languageCode) : forBrowserLanguage();
}

export function loadHealthMetrics(): DailyHealthMetric[] {
  try {
    const raw = localStorage.getItem(HEALTH_METRICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DailyHealthMetric[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date))
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    return [];
  }
}

export function saveHealthMetrics(metrics: DailyHealthMetric[]): void {
  try {
    const trimmed = [...metrics]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 365);
    localStorage.setItem(HEALTH_METRICS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota issues
  }
}

export function mergeHealthMetrics(
  existing: DailyHealthMetric[],
  incoming: DailyHealthMetric[],
): { merged: DailyHealthMetric[]; changed: DailyHealthMetric[] } {
  const byDate = new Map<string, DailyHealthMetric>();
  for (const item of existing) {
    byDate.set(item.date, { ...item });
  }

  const changedDates = new Set<string>();

  for (const inc of incoming) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inc.date)) continue;
    const prev = byDate.get(inc.date);
    if (!prev) {
      byDate.set(inc.date, { ...inc });
      changedDates.add(inc.date);
      continue;
    }

    const useIncWeight =
      typeof inc.weightKg === 'number' &&
      (typeof prev.weightTimestamp !== 'number' ||
        (typeof inc.weightTimestamp === 'number' && inc.weightTimestamp >= prev.weightTimestamp));

    const useIncLatestHr =
      typeof inc.latestHeartRate === 'number' &&
      (typeof prev.latestHeartRateTimestamp !== 'number' ||
        (typeof inc.latestHeartRateTimestamp === 'number' &&
          inc.latestHeartRateTimestamp >= prev.latestHeartRateTimestamp));

    const mergedItem: DailyHealthMetric = {
      date: inc.date,
      sleepMinutes: inc.sleepMinutes ?? prev.sleepMinutes,
      deepSleepMinutes: inc.deepSleepMinutes ?? prev.deepSleepMinutes,
      remSleepMinutes: inc.remSleepMinutes ?? prev.remSleepMinutes,
      lightSleepMinutes: inc.lightSleepMinutes ?? prev.lightSleepMinutes,
      sleepScore: inc.sleepScore ?? prev.sleepScore,
      restingHeartRate: inc.restingHeartRate ?? prev.restingHeartRate,
      avgHeartRate: inc.avgHeartRate ?? prev.avgHeartRate,
      latestHeartRate: useIncLatestHr ? inc.latestHeartRate : prev.latestHeartRate,
      latestHeartRateTimestamp: useIncLatestHr
        ? (inc.latestHeartRateTimestamp ?? prev.latestHeartRateTimestamp)
        : prev.latestHeartRateTimestamp,
      steps:
        typeof inc.steps === 'number' && typeof prev.steps === 'number'
          ? Math.max(inc.steps, prev.steps)
          : (inc.steps ?? prev.steps),
      activeCalories:
        typeof inc.activeCalories === 'number' && typeof prev.activeCalories === 'number'
          ? Math.max(inc.activeCalories, prev.activeCalories)
          : (inc.activeCalories ?? prev.activeCalories),
      weightKg: useIncWeight ? inc.weightKg : prev.weightKg,
      weightTimestamp: useIncWeight ? (inc.weightTimestamp ?? prev.weightTimestamp) : prev.weightTimestamp,
      source: inc.source,
      updatedAt: Math.max(inc.updatedAt, prev.updatedAt),
    };

    byDate.set(inc.date, mergedItem);
    changedDates.add(inc.date);
  }

  const merged = Array.from(byDate.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 365);
  saveHealthMetrics(merged);

  const changed = merged.filter((m) => changedDates.has(m.date));
  return { merged, changed };
}

export function loadWorkouts(): WorkoutWithSets[] {
  try {
    const raw = localStorage.getItem(WORKOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WorkoutWithSets[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
  } catch {
    return [];
  }
}

export function saveWorkoutsList(workouts: WorkoutWithSets[]): void {
  try {
    localStorage.setItem(WORKOUTS_KEY, JSON.stringify(workouts));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadCustomAccessories(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ACCESSORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item).trim().slice(0, 40))
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

export function saveCustomAccessories(items: string[]): void {
  try {
    localStorage.setItem(CUSTOM_ACCESSORIES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

export function insertWorkout(
  current: WorkoutWithSets[],
  log: Omit<WorkoutLogEntity, 'id'>,
  sets: Array<Omit<ExerciseSetLogEntity, 'id' | 'workoutLogId'>>,
): WorkoutWithSets[] {
  const workoutId = Date.now() + Math.floor(Math.random() * 1000);
  const fullLog: WorkoutLogEntity = { ...log, id: workoutId };
  const fullSets: ExerciseSetLogEntity[] = sets.map((s, idx) => ({
    ...s,
    id: workoutId * 1000 + idx + 1,
    workoutLogId: workoutId,
  }));
  const next = [{ workoutLog: fullLog, sets: fullSets }, ...current].sort(
    (a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp,
  );
  saveWorkoutsList(next);
  return next;
}

export function mergeImportedCardioWorkouts(
  current: WorkoutWithSets[],
  imported: ImportedCardioWorkout[],
  unit: WeightUnit,
  target1RM: number,
): {
  workouts: WorkoutWithSets[];
  added: number;
  updated: number;
  changedWorkouts: WorkoutWithSets[];
} {
  const next = [...current];
  let added = 0;
  let updated = 0;
  const changedWorkouts: WorkoutWithSets[] = [];

  // Allocate unique numeric IDs safely
  const existingIds = new Set(next.map((w) => w.workoutLog.id));
  let seed = Date.now();
  const nextNumericId = () => {
    while (existingIds.has(seed)) {
      seed += 1;
    }
    existingIds.add(seed);
    return seed++;
  };

  for (const item of imported) {
    const existingIdx = next.findIndex((w) => {
      if (w.workoutLog.externalId && w.workoutLog.externalId === item.externalId) {
        return true;
      }
      if (
        w.workoutLog.cardioMetrics &&
        Math.abs(w.workoutLog.timestamp - item.timestamp) <= 60_000 &&
        w.workoutLog.cardioMetrics.sportType.toLowerCase() === item.sportType.toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    const cardioMetrics = {
      sportType: item.sportType.slice(0, 64),
      ...(typeof item.distanceMeters === 'number' && item.distanceMeters >= 0
        ? { distanceMeters: Math.round(item.distanceMeters) }
        : {}),
      ...(typeof item.caloriesBurned === 'number' && item.caloriesBurned >= 0
        ? { caloriesBurned: Math.round(item.caloriesBurned) }
        : {}),
      ...(typeof item.avgHeartRate === 'number' && item.avgHeartRate >= 20 && item.avgHeartRate <= 250
        ? { avgHeartRate: Math.round(item.avgHeartRate) }
        : {}),
      ...(typeof item.maxHeartRate === 'number' && item.maxHeartRate >= 20 && item.maxHeartRate <= 260
        ? { maxHeartRate: Math.round(item.maxHeartRate) }
        : {}),
      ...(typeof item.steps === 'number' && item.steps >= 0 ? { steps: Math.round(item.steps) } : {}),
    };

    if (existingIdx >= 0) {
      const prev = next[existingIdx];
      const updatedEntry: WorkoutWithSets = {
        workoutLog: {
          ...prev.workoutLog,
          sessionTitle: item.title.slice(0, 200),
          timestamp: item.timestamp,
          totalDurationSeconds: Math.max(0, Math.round(item.durationSeconds)),
          source: item.source,
          externalId: item.externalId.slice(0, 128),
          cardioMetrics,
        },
        sets: prev.sets,
      };
      next[existingIdx] = updatedEntry;
      changedWorkouts.push(updatedEntry);
      updated += 1;
    } else {
      const workoutId = nextNumericId();
      const createdEntry: WorkoutWithSets = {
        workoutLog: {
          id: workoutId,
          sessionId: 0,
          sessionTitle: item.title.slice(0, 200),
          target1RM,
          unit,
          timestamp: item.timestamp,
          totalDurationSeconds: Math.max(0, Math.round(item.durationSeconds)),
          isCompleted: true,
          source: item.source,
          externalId: item.externalId.slice(0, 128),
          cardioMetrics,
        },
        sets: [],
      };
      next.push(createdEntry);
      changedWorkouts.push(createdEntry);
      added += 1;
    }
  }

  const sorted = next.sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
  saveWorkoutsList(sorted);
  return { workouts: sorted, added, updated, changedWorkouts };
}

export function deleteWorkoutById(current: WorkoutWithSets[], logId: number): WorkoutWithSets[] {
  const next = current.filter((w) => w.workoutLog.id !== logId);
  saveWorkoutsList(next);
  return next;
}

export const BENCH_NAMES = new Set(['Heavy Single', 'Bench press', 'Bench Press', 'Paused Bench']);
export const SQUAT_NAMES = new Set(['Barbell Squat', 'Front Squat']);
export const DEADLIFT_NAMES = new Set(['Deadlift', 'Sumo Deadlift', 'Romanian Deadlift', 'Stiff-Legged Deadlift']);

function computeBestByNames(
  workouts: WorkoutWithSets[],
  names: Set<string>,
  displayUnit: WeightUnit = 'kg',
): number | null {
  let maxKg: number | null = null;
  for (const w of workouts) {
    for (const s of w.sets) {
      if (s.isCompleted && names.has(s.exerciseName)) {
        const kg = RankingEngine.toKg(s.actualWeight, w.workoutLog.unit);
        if (maxKg === null || kg > maxKg) {
          maxKg = kg;
        }
      }
    }
  }
  if (maxKg === null) return null;
  return Math.round(RankingEngine.fromKg(maxKg, displayUnit) * 2.0) / 2.0;
}

export function computeBestBenchLifted(workouts: WorkoutWithSets[], displayUnit: WeightUnit = 'kg'): number | null {
  return computeBestByNames(workouts, BENCH_NAMES, displayUnit);
}

export function computeBestSquatLifted(workouts: WorkoutWithSets[], displayUnit: WeightUnit = 'kg'): number | null {
  return computeBestByNames(workouts, SQUAT_NAMES, displayUnit);
}

export function computeBestDeadliftLifted(workouts: WorkoutWithSets[], displayUnit: WeightUnit = 'kg'): number | null {
  return computeBestByNames(workouts, DEADLIFT_NAMES, displayUnit);
}

export function findLastLift(workouts: WorkoutWithSets[], exerciseName: string): LastLift | null {
  const target = exerciseName.trim().toLowerCase();
  const sorted = [...workouts].sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
  for (const w of sorted) {
    for (let i = w.sets.length - 1; i >= 0; i--) {
      const s = w.sets[i];
      if (s.isCompleted && s.actualWeight > 0 && s.exerciseName.trim().toLowerCase() === target) {
        return { weight: s.actualWeight, unit: w.workoutLog.unit };
      }
    }
  }
  return null;
}

export function findLastExerciseSets(
  workouts: WorkoutWithSets[],
  exerciseName: string,
): Array<{ weight: number; reps: number; unit: WeightUnit }> {
  const target = exerciseName.trim().toLowerCase();
  const sorted = [...workouts].sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
  for (const w of sorted) {
    const matching = w.sets.filter(
      (s) => s.isCompleted && s.actualWeight > 0 && s.exerciseName.trim().toLowerCase() === target,
    );
    if (matching.length > 0) {
      return matching.map((s) => ({
        weight: s.actualWeight,
        reps: s.actualReps,
        unit: w.workoutLog.unit,
      }));
    }
  }
  return [];
}

export type MainLiftKind = 'bench' | 'squat' | 'deadlift';

export interface TargetTimeEstimate {
  status: 'no_data' | 'reached' | 'trend_pace' | 'typical_pace';
  daysRemaining: number | null;
  weeklyRateDisplay: number | null;
  currentBestEst1RM: number | null;
}

const TYPICAL_WEEKLY_GAIN_KG: Record<MainLiftKind, number> = {
  bench: 1.0,
  squat: 1.5,
  deadlift: 2.0,
};

function liftNameSet(lift: MainLiftKind): Set<string> {
  switch (lift) {
    case 'bench':
      return BENCH_NAMES;
    case 'squat':
      return SQUAT_NAMES;
    case 'deadlift':
      return DEADLIFT_NAMES;
  }
}

export function estimateRecentLift1RM(
  workouts: WorkoutWithSets[],
  lift: MainLiftKind,
  displayUnit: WeightUnit,
): { est1RM: number; bestRecentWeight: number } | null {
  const sorted = [...workouts].sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);

  const primaryNames =
    lift === 'bench'
      ? new Set(['heavy single', 'bench press', 'paused bench'])
      : lift === 'squat'
        ? new Set(['barbell squat'])
        : new Set(['deadlift', 'sumo deadlift']);

  const fallbackNames = new Set(Array.from(liftNameSet(lift)).map((n) => n.toLowerCase()));

  const collectFromNames = (allowed: Set<string>) => {
    const matchedSessions: ExerciseSetLogEntity[][] = [];
    const sessionUnits: WeightUnit[] = [];
    for (const w of sorted) {
      const matchingSets = w.sets.filter(
        (s) =>
          s.isCompleted &&
          s.actualWeight > 0 &&
          s.actualReps > 0 &&
          allowed.has(s.exerciseName.trim().toLowerCase()),
      );
      if (matchingSets.length > 0) {
        matchedSessions.push(matchingSets);
        sessionUnits.push(w.workoutLog.unit);
        if (matchedSessions.length >= 3) break;
      }
    }
    if (matchedSessions.length === 0) return null;

    let maxEstKg = 0;
    let maxWeightKg = 0;
    for (let i = 0; i < matchedSessions.length; i++) {
      const unit = sessionUnits[i];
      for (const s of matchedSessions[i]) {
        const loadKg = RankingEngine.toKg(s.actualWeight, unit);
        const estKg = RankingEngine.estimateOneRepMax(loadKg, s.actualReps);
        if (estKg > maxEstKg) maxEstKg = estKg;
        if (loadKg > maxWeightKg) maxWeightKg = loadKg;
      }
    }
    if (maxEstKg <= 0) return null;
    return {
      est1RM: RankingEngine.fromKg(maxEstKg, displayUnit),
      bestRecentWeight: Math.round(RankingEngine.fromKg(maxWeightKg, displayUnit) * 2) / 2,
    };
  };

  return collectFromNames(primaryNames) ?? collectFromNames(fallbackNames);
}

export function estimateTimeToTarget1RM(
  workouts: WorkoutWithSets[],
  lift: MainLiftKind,
  target1RM: number,
  unit: WeightUnit,
): TargetTimeEstimate {
  if (!Number.isFinite(target1RM) || target1RM <= 0) {
    return {
      status: 'no_data',
      daysRemaining: null,
      weeklyRateDisplay: null,
      currentBestEst1RM: null,
    };
  }

  const names = liftNameSet(lift);
  const dailyMap = new Map<string, { dayMs: number; peakEst: number }>();

  for (const w of workouts) {
    const dt = new Date(w.workoutLog.timestamp);
    const dayMs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

    for (const s of w.sets) {
      if (!s.isCompleted || s.actualWeight <= 0 || s.actualReps <= 0 || !names.has(s.exerciseName)) {
        continue;
      }
      const loadKg = RankingEngine.toKg(s.actualWeight, w.workoutLog.unit);
      const estKg = RankingEngine.estimateOneRepMax(loadKg, s.actualReps);
      const estDisplay = RankingEngine.fromKg(estKg, unit);
      const existing = dailyMap.get(key);
      if (!existing || estDisplay > existing.peakEst) {
        dailyMap.set(key, { dayMs, peakEst: estDisplay });
      }
    }
  }

  const dailyPeaks = Array.from(dailyMap.values()).sort((a, b) => a.dayMs - b.dayMs);
  if (dailyPeaks.length === 0) {
    return {
      status: 'no_data',
      daysRemaining: null,
      weeklyRateDisplay: null,
      currentBestEst1RM: null,
    };
  }

  const bestEst = dailyPeaks.reduce((m, d) => (d.peakEst > m ? d.peakEst : m), 0);
  const roundedBest = Math.round(bestEst * 10) / 10;

  if (bestEst >= target1RM) {
    return {
      status: 'reached',
      daysRemaining: 0,
      weeklyRateDisplay: null,
      currentBestEst1RM: roundedBest,
    };
  }

  const remaining = target1RM - bestEst;

  if (dailyPeaks.length >= 2) {
    const firstDayMs = dailyPeaks[0].dayMs;
    const dayMsUnit = 24 * 60 * 60 * 1000;
    const pts = dailyPeaks.map((d) => ({
      x: (d.dayMs - firstDayMs) / dayMsUnit,
      y: d.peakEst,
    }));
    const n = pts.length;
    const meanX = pts.reduce((acc, p) => acc + p.x, 0) / n;
    const meanY = pts.reduce((acc, p) => acc + p.y, 0) / n;
    let num = 0;
    let den = 0;
    for (const p of pts) {
      const dx = p.x - meanX;
      num += dx * (p.y - meanY);
      den += dx * dx;
    }
    const slopePerDay = den > 0 ? num / den : 0;

    if (slopePerDay > 0.02) {
      const weeklyRate = slopePerDay * 7;
      const daysRemaining = Math.max(1, Math.min(3650, Math.ceil(remaining / slopePerDay)));
      return {
        status: 'trend_pace',
        daysRemaining,
        weeklyRateDisplay: Math.round(weeklyRate * 10) / 10,
        currentBestEst1RM: roundedBest,
      };
    }
  }

  const typicalWeekly = RankingEngine.fromKg(TYPICAL_WEEKLY_GAIN_KG[lift], unit);
  const daysRemaining = Math.max(1, Math.min(3650, Math.ceil((remaining / typicalWeekly) * 7)));
  return {
    status: 'typical_pace',
    daysRemaining,
    weeklyRateDisplay: Math.round(typicalWeekly * 10) / 10,
    currentBestEst1RM: roundedBest,
  };
}

export function formatEtaParts(days: number): {
  value: string;
  unitKey: 'days' | 'wks' | 'mos' | 'yrs';
} {
  if (days < 7) {
    return { value: `~${days}`, unitKey: 'days' };
  }
  if (days < 70) {
    return { value: `~${Math.max(1, Math.round(days / 7))}`, unitKey: 'wks' };
  }
  if (days < 365) {
    return { value: `~${Math.max(2, Math.round(days / 30))}`, unitKey: 'mos' };
  }
  const years = Math.round((days / 365) * 10) / 10;
  return { value: `~${years}`, unitKey: 'yrs' };
}
