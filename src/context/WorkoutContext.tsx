/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ExerciseLibrary } from '../data/ExerciseLibrary';
import { RankingEngine } from '../data/RankingEngine';
import { Splits } from '../data/Splits';
import { auth, db, handleFirestoreError, onAuthStateChanged, OperationType } from '../services/firebase';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, deleteDoc, query, where } from 'firebase/firestore';
import { parseMiFitnessFiles } from '../data/miFitnessImporter';
import { getHealthConnectAvailability, syncFromHealthConnect } from '../services/healthConnect';
import {
  computeBestBenchLifted,
  computeBestDeadliftLifted,
  computeBestSquatLifted,
  deleteWorkoutById,
  estimateRecentLift1RM,
  findLastExerciseSets,
  insertWorkout,
  loadCustomAccessories,
  loadHealthMetrics,
  loadPreferences,
  loadWorkouts,
  mergeHealthMetrics,
  mergeImportedCardioWorkouts,
  resolveLanguage,
  saveCustomAccessories,
  savePreferences,
  saveWorkoutsList,
  StoredPreferences,
} from '../data/storage';
import { TargetLiftKind } from '../components/Edit1RMModal';
import {
  ActiveExerciseState,
  ActiveWorkoutState,
  AppLanguage,
  DailyHealthMetric,
  ExerciseItem,
  ExerciseSetState,
  ExerciseTemplate,
  HealthConnectAvailability,
  HealthDataSource,
  LoggedSet,
  MiFitnessImportSummary,
  MiFitnessSyncPayload,
  MuscleGroup,
  MuscleRankInfo,
  OverallRank,
  WeightUnit,
  WorkoutSessionTemplate,
  WorkoutWithSets,
  LiftingAccessory,
  PublicProfileEntity,
  ActivityEntity,
} from '../types/models';

interface WorkoutContextValue {
  target1RM: number;
  targetSquat1RM: number;
  targetDeadlift1RM: number;
  weightUnit: WeightUnit;
  bodyweightKg: number;
  bodyweightUpdatedAt: number | null;
  lastMiFitnessSyncAt: number | null;
  lastMiFitnessSyncSource: HealthDataSource | null;
  healthMetrics: DailyHealthMetric[];
  latestHealthMetric: DailyHealthMetric | null;
  healthConnectAvailability: HealthConnectAvailability;
  miFitnessSyncing: boolean;
  miFitnessError: string | null;
  lastImportSummary: MiFitnessImportSummary | null;
  language: AppLanguage;
  historyWorkouts: WorkoutWithSets[];
  bestBenchLifted: number | null;
  bestSquatLifted: number | null;
  bestDeadliftLifted: number | null;
  totalWorkoutsCompleted: number;
  muscleRanks: Record<MuscleGroup, MuscleRankInfo>;
  overallRank: OverallRank;
  activeWorkout: ActiveWorkoutState | null;
  communityProfiles: PublicProfileEntity[];
  activities: ActivityEntity[];
  followingUids: string[];
  toggleFollow: (uid: string) => void;
  customAccessories: string[];
  timerSecondsRemaining: number;
  timerTotalSeconds: number;
  isTimerRunning: boolean;

  updateTarget1RM: (newTarget: number) => void;
  updateTargetSquat1RM: (newTarget: number) => void;
  updateTargetDeadlift1RM: (newTarget: number) => void;
  updateWeightUnit: (unit: WeightUnit) => void;
  updateTargetsAndUnit: (targets: { bench: number; squat: number; deadlift: number; unit: WeightUnit }) => void;
  setLanguage: (lang: AppLanguage) => void;
  updateBodyweightKg: (kg: number) => void;
  importMiFitnessFiles: (files: FileList | File[]) => Promise<MiFitnessImportSummary>;
  syncHealthConnect: (daysBack?: number) => Promise<MiFitnessImportSummary>;
  clearMiFitnessError: () => void;
  startSplitDay: (splitId: string, dayIndex: number) => void;
  startQuickWorkout: (exerciseId?: string | null) => void;
  startLiftGoalWorkout: (liftKind: TargetLiftKind) => void;
  addExercise: (item: ExerciseItem) => void;
  removeExercise: (exerciseIndex: number) => void;
  addSet: (exerciseIndex: number) => void;
  removeSet: (exerciseIndex: number, setIndex: number) => void;
  toggleSetCompletion: (exerciseIndex: number, setIndex: number) => void;
  updateSetWeight: (exerciseIndex: number, setIndex: number, weight: number) => void;
  updateSetReps: (exerciseIndex: number, setIndex: number, reps: number) => void;
  updateSetRpe: (exerciseIndex: number, setIndex: number, rpe: number | undefined) => void;
  toggleSetAccessory: (exerciseIndex: number, setIndex: number, accessory: LiftingAccessory) => void;
  applyExerciseAccessories: (exerciseIndex: number, accessories: LiftingAccessory[]) => void;
  addCustomAccessory: (name: string) => void;
  startTimer: (durationSeconds: number) => void;
  stopTimer: () => void;
  finishWorkout: (onSaved: () => void) => void;
  cancelWorkout: () => void;
  deleteWorkoutLog: (logId: number) => void;
}

const WorkoutContext = createContext<WorkoutContextValue | null>(null);

function sanitizeWorkoutForCloud(w: WorkoutWithSets, userId: string) {
  const log = w.workoutLog;
  const cardio = log.cardioMetrics;
  const sanitizedCardio = cardio
    ? {
        sportType: String(cardio.sportType || 'Cardio Session').slice(0, 64),
        ...(typeof cardio.distanceMeters === 'number' && Number.isFinite(cardio.distanceMeters) && cardio.distanceMeters >= 0
          ? { distanceMeters: Math.round(cardio.distanceMeters) }
          : {}),
        ...(typeof cardio.caloriesBurned === 'number' && Number.isFinite(cardio.caloriesBurned) && cardio.caloriesBurned >= 0
          ? { caloriesBurned: Math.round(cardio.caloriesBurned) }
          : {}),
        ...(typeof cardio.avgHeartRate === 'number' && cardio.avgHeartRate >= 20 && cardio.avgHeartRate <= 250
          ? { avgHeartRate: Math.round(cardio.avgHeartRate) }
          : {}),
        ...(typeof cardio.maxHeartRate === 'number' && cardio.maxHeartRate >= 20 && cardio.maxHeartRate <= 260
          ? { maxHeartRate: Math.round(cardio.maxHeartRate) }
          : {}),
        ...(typeof cardio.steps === 'number' && Number.isFinite(cardio.steps) && cardio.steps >= 0
          ? { steps: Math.round(cardio.steps) }
          : {}),
      }
    : undefined;

  return {
    userId,
    workoutLog: {
      id: Number(log.id),
      sessionId: Number(log.sessionId ?? 0),
      sessionTitle: String(log.sessionTitle || 'Workout').slice(0, 200),
      target1RM: Number(log.target1RM || 100),
      unit: log.unit === 'lbs' ? 'lbs' : 'kg',
      timestamp: Number(log.timestamp || Date.now()),
      totalDurationSeconds: Number(log.totalDurationSeconds || 0),
      isCompleted: Boolean(log.isCompleted),
      ...(log.source === 'manual' || log.source === 'mi_fitness' || log.source === 'health_connect'
        ? { source: log.source }
        : {}),
      ...(log.externalId ? { externalId: String(log.externalId).slice(0, 128) } : {}),
      ...(sanitizedCardio ? { cardioMetrics: sanitizedCardio } : {}),
    },
    sets: (Array.isArray(w.sets) ? w.sets : []).slice(0, 200).map((s) => ({
      id: Number(s.id),
      workoutLogId: Number(s.workoutLogId),
      exerciseName: String(s.exerciseName || '').slice(0, 128),
      setIndex: Number(s.setIndex),
      targetWeight: Number(s.targetWeight || 0),
      targetReps: Number(s.targetReps || 0),
      actualWeight: Number(s.actualWeight || 0),
      actualReps: Number(s.actualReps || 0),
      isCompleted: Boolean(s.isCompleted),
      ...(typeof s.rpe === 'number' && Number.isFinite(s.rpe) && s.rpe >= 1 && s.rpe <= 10
        ? { rpe: Math.round(s.rpe * 2) / 2 }
        : {}),
      accessories: Array.isArray(s.accessories)
        ? s.accessories
            .slice(0, 16)
            .map((a) => String(a).trim().slice(0, 40))
            .filter(Boolean)
        : [],
    })),
  };
}

function sanitizeHealthMetricForCloud(m: DailyHealthMetric, userId: string) {
  const metricId = `${userId}_${m.date}`.slice(0, 128);
  return {
    id: metricId,
    userId,
    date: m.date,
    source: m.source,
    updatedAt: Number(m.updatedAt || Date.now()),
    ...(typeof m.sleepMinutes === 'number' && m.sleepMinutes >= 0 && m.sleepMinutes <= 1440
      ? { sleepMinutes: Math.round(m.sleepMinutes) }
      : {}),
    ...(typeof m.deepSleepMinutes === 'number' && m.deepSleepMinutes >= 0 && m.deepSleepMinutes <= 1440
      ? { deepSleepMinutes: Math.round(m.deepSleepMinutes) }
      : {}),
    ...(typeof m.remSleepMinutes === 'number' && m.remSleepMinutes >= 0 && m.remSleepMinutes <= 1440
      ? { remSleepMinutes: Math.round(m.remSleepMinutes) }
      : {}),
    ...(typeof m.lightSleepMinutes === 'number' && m.lightSleepMinutes >= 0 && m.lightSleepMinutes <= 1440
      ? { lightSleepMinutes: Math.round(m.lightSleepMinutes) }
      : {}),
    ...(typeof m.sleepScore === 'number' && m.sleepScore >= 0 && m.sleepScore <= 100
      ? { sleepScore: Math.round(m.sleepScore) }
      : {}),
    ...(typeof m.restingHeartRate === 'number' && m.restingHeartRate >= 20 && m.restingHeartRate <= 220
      ? { restingHeartRate: Math.round(m.restingHeartRate) }
      : {}),
    ...(typeof m.avgHeartRate === 'number' && m.avgHeartRate >= 20 && m.avgHeartRate <= 240
      ? { avgHeartRate: Math.round(m.avgHeartRate) }
      : {}),
    ...(typeof m.steps === 'number' && m.steps >= 0 && m.steps <= 300000
      ? { steps: Math.round(m.steps) }
      : {}),
    ...(typeof m.activeCalories === 'number' && m.activeCalories >= 0 && m.activeCalories <= 30000
      ? { activeCalories: Math.round(m.activeCalories) }
      : {}),
    ...(typeof m.weightKg === 'number' && m.weightKg >= 20 && m.weightKg <= 400
      ? { weightKg: Math.round(m.weightKg * 10) / 10 }
      : {}),
    ...(typeof m.weightTimestamp === 'number' && m.weightTimestamp > 0
      ? { weightTimestamp: Math.round(m.weightTimestamp) }
      : {}),
  };
}

function buildUserCreatePayload(
  user: { uid: string; email: string | null; displayName: string | null; photoURL: string | null },
  p: StoredPreferences,
) {
  const payload: Record<string, unknown> = {
    uid: user.uid,
    email: (user.email || `${user.uid}@users.local`).slice(0, 256),
    targetBench: p.target1RM,
    targetSquat: p.targetSquat1RM,
    targetDeadlift: p.targetDeadlift1RM,
    weightUnit: p.weightUnit,
    bodyweightKg: p.bodyweightKg,
    createdAt: new Date().toISOString(),
  };
  if (typeof p.bodyweightUpdatedAt === 'number' && p.bodyweightUpdatedAt >= 0) {
    payload.bodyweightUpdatedAt = p.bodyweightUpdatedAt;
  }
  if (typeof p.lastMiFitnessSyncAt === 'number' && p.lastMiFitnessSyncAt >= 0) {
    payload.lastMiFitnessSyncAt = p.lastMiFitnessSyncAt;
  }
  if (p.lastMiFitnessSyncSource) {
    payload.lastMiFitnessSyncSource = p.lastMiFitnessSyncSource;
  }
  if (user.displayName) {
    payload.displayName = user.displayName.slice(0, 128);
  }
  if (user.photoURL) {
    payload.photoURL = user.photoURL.slice(0, 512);
  }
  if (p.languageCode) {
    payload.languageCode = p.languageCode.slice(0, 16);
  }
  return payload;
}

function buildActiveExercise(template: ExerciseTemplate, targetWeight: number): ActiveExerciseState {
  const sets: ExerciseSetState[] = Array.from({ length: template.totalSets }, (_, idx) => ({
    setIndex: idx + 1,
    targetWeight,
    targetReps: template.targetReps,
    actualWeight: targetWeight,
    actualReps: template.targetReps,
    isCompleted: false,
    durationSeconds: template.targetDurationSeconds,
  }));
  return {
    template,
    calculatedTargetWeight: targetWeight,
    sets,
  };
}

export const WorkoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<StoredPreferences>(() => loadPreferences());
  const [historyWorkouts, setHistoryWorkouts] = useState<WorkoutWithSets[]>(() => loadWorkouts());
  const [healthMetrics, setHealthMetrics] = useState<DailyHealthMetric[]>(() => loadHealthMetrics());
  const [miFitnessSyncing, setMiFitnessSyncing] = useState(false);
  const [miFitnessError, setMiFitnessError] = useState<string | null>(null);
  const [lastImportSummary, setLastImportSummary] = useState<MiFitnessImportSummary | null>(null);
  const [customAccessories, setCustomAccessories] = useState<string[]>(() => loadCustomAccessories());
  const [activeWorkout, setActiveWorkout] = useState<ActiveWorkoutState | null>(null);
  const [timerSecondsRemaining, setTimerSecondsRemaining] = useState(0);
  const [timerTotalSeconds, setTimerTotalSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const timerIntervalRef = useRef<number | null>(null);
  const prefsRef = useRef<StoredPreferences>(prefs);
  prefsRef.current = prefs;
  const healthMetricsRef = useRef<DailyHealthMetric[]>(healthMetrics);
  healthMetricsRef.current = healthMetrics;
  const historyWorkoutsRef = useRef<WorkoutWithSets[]>(historyWorkouts);
  historyWorkoutsRef.current = historyWorkouts;

  const healthConnectAvailability = useMemo(() => getHealthConnectAvailability(), []);
  const latestHealthMetric = useMemo(() => healthMetrics[0] ?? null, [healthMetrics]);

  const language = useMemo(() => resolveLanguage(prefs.languageCode), [prefs.languageCode]);

  const DEMO_ACTIVITIES: ActivityEntity[] = useMemo(
    () => [
      {
        id: 'act_1',
        uid: 'demo_1',
        displayName: 'Alex Thor',
        photoURL: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        message: 'hit a new Bench Press PR: 140 kg with Belt & Wrist Wraps',
        timestamp: Date.now() - 1000 * 60 * 45,
      },
      {
        id: 'act_2',
        uid: 'demo_2',
        displayName: 'Sarah Lift',
        photoURL: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        message: 'completed Heavy Squat Session with 150 kg (RPE 9)',
        timestamp: Date.now() - 1000 * 60 * 180,
      },
    ],
    [],
  );

  const DEMO_COMMUNITY_PROFILES: PublicProfileEntity[] = useMemo(
    () => [
      {
        uid: 'demo_1',
        displayName: 'Alex Thor',
        photoURL: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        bestBench: 140,
        bestSquat: 200,
        bestDeadlift: 240,
        bodyweightKg: 82,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        uid: 'demo_2',
        displayName: 'Sarah Lift',
        photoURL: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        bestBench: 95,
        bestSquat: 150,
        bestDeadlift: 180,
        bodyweightKg: 65,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    [],
  );

  const [communityProfiles, setCommunityProfiles] = useState<PublicProfileEntity[]>(() => DEMO_COMMUNITY_PROFILES);
  const [activities, setActivities] = useState<ActivityEntity[]>(() => DEMO_ACTIVITIES);
  const [followingUids, setFollowingUids] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('benchpr_following_v1');
      return raw ? JSON.parse(raw) : ['demo_1', 'demo_2'];
    } catch {
      return ['demo_1', 'demo_2'];
    }
  });

  const toggleFollow = useCallback((targetUid: string) => {
    setFollowingUids((prev) => {
      const next = prev.includes(targetUid)
        ? prev.filter((id) => id !== targetUid)
        : [...prev, targetUid];
      try {
        localStorage.setItem('benchpr_following_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const publishActivity = useCallback(async (user: { uid: string; displayName: string | null; photoURL: string | null }, message: string) => {
    const cleanMessage = message.trim().slice(0, 300);
    if (!cleanMessage) return;

    const act: ActivityEntity = {
      id: `${user.uid}_${Date.now()}`.slice(0, 128),
      uid: user.uid,
      displayName: (user.displayName || 'Athlete').slice(0, 128),
      ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 512) } : {}),
      message: cleanMessage,
      timestamp: Date.now(),
    };
    const actPath = `activities/${act.id}`;
    try {
      await setDoc(doc(db, 'activities', act.id), act);
      setActivities((prev) => [act, ...prev]);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, actPath);
      } catch (loggedErr) {
        console.error('Failed to publish activity:', loggedErr);
      }
    }
  }, []);

  const fetchActivities = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, 'activities'));
      const acts: ActivityEntity[] = snap.docs.map((d) => d.data() as ActivityEntity);
      if (acts.length > 0) {
        setActivities(acts.sort((a, b) => b.timestamp - a.timestamp));
      } else {
        setActivities(DEMO_ACTIVITIES);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'activities');
      } catch (loggedErr) {
        console.error('Failed to fetch activities:', loggedErr);
      }
      setActivities(DEMO_ACTIVITIES);
    }
  }, [DEMO_ACTIVITIES]);

  const publishPublicProfile = useCallback(async (user: { uid: string; displayName: string | null; photoURL: string | null }, currentPrefs: StoredPreferences, workouts: WorkoutWithSets[]) => {
    const bestB = computeBestBenchLifted(workouts, 'kg');
    const bestS = computeBestSquatLifted(workouts, 'kg');
    const bestD = computeBestDeadliftLifted(workouts, 'kg');
    const clampedBw =
      typeof currentPrefs.bodyweightKg === 'number' &&
      Number.isFinite(currentPrefs.bodyweightKg) &&
      currentPrefs.bodyweightKg >= 20 &&
      currentPrefs.bodyweightKg <= 400
        ? currentPrefs.bodyweightKg
        : 75;
    const payload: PublicProfileEntity = {
      uid: user.uid,
      displayName: (user.displayName || 'Athlete').slice(0, 128),
      ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 512) } : {}),
      bestBench: bestB !== null ? Math.max(0, bestB) : 0,
      bestSquat: bestS !== null ? Math.max(0, bestS) : 0,
      bestDeadlift: bestD !== null ? Math.max(0, bestD) : 0,
      bodyweightKg: clampedBw,
      updatedAt: new Date().toISOString(),
    };
    const profilePath = `publicProfiles/${user.uid}`;
    try {
      await setDoc(doc(db, 'publicProfiles', user.uid), payload);
      setCommunityProfiles((prev) => {
        const index = prev.findIndex((p) => p.uid === user.uid);
        if (index >= 0) {
          const updated = [...prev];
          updated[index] = payload;
          return updated;
        }
        return [payload, ...prev];
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      } catch (loggedErr) {
        console.error('Failed to publish public profile:', loggedErr);
      }
    }
  }, []);

  const fetchCommunity = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, 'publicProfiles'));
      const profiles: PublicProfileEntity[] = snap.docs.map((d) => d.data() as PublicProfileEntity);
      if (profiles.length > 0) {
        setCommunityProfiles(profiles);
      } else {
        setCommunityProfiles(DEMO_COMMUNITY_PROFILES);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'publicProfiles');
      } catch (loggedErr) {
        console.error('Failed to fetch community profiles:', loggedErr);
      }
      setCommunityProfiles(DEMO_COMMUNITY_PROFILES);
    }
  }, [DEMO_COMMUNITY_PROFILES]);

  // Sync with Firestore when auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setActivities(DEMO_ACTIVITIES);
        setCommunityProfiles(DEMO_COMMUNITY_PROFILES);
        return;
      }
      const currentPrefs = prefsRef.current;

      // Sync user profile & prefs
      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      try {
        let userSnap;
        try {
          userSnap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, userPath);
        }

        let syncedPrefs = currentPrefs;
        let workoutsToPublish: WorkoutWithSets[] = [];
        if (userSnap.exists()) {
          const data = userSnap.data();
          const cloudPrefs: StoredPreferences = {
            target1RM: typeof data.targetBench === 'number' && data.targetBench > 0 ? data.targetBench : currentPrefs.target1RM,
            targetSquat1RM: typeof data.targetSquat === 'number' && data.targetSquat > 0 ? data.targetSquat : currentPrefs.targetSquat1RM,
            targetDeadlift1RM: typeof data.targetDeadlift === 'number' && data.targetDeadlift > 0 ? data.targetDeadlift : currentPrefs.targetDeadlift1RM,
            weightUnit: data.weightUnit === 'lbs' ? 'lbs' : data.weightUnit === 'kg' ? 'kg' : currentPrefs.weightUnit,
            bodyweightKg: typeof data.bodyweightKg === 'number' && data.bodyweightKg >= 20 && data.bodyweightKg <= 400 ? data.bodyweightKg : currentPrefs.bodyweightKg,
            bodyweightUpdatedAt:
              typeof data.bodyweightUpdatedAt === 'number' && data.bodyweightUpdatedAt >= 0
                ? data.bodyweightUpdatedAt
                : currentPrefs.bodyweightUpdatedAt,
            lastMiFitnessSyncAt:
              typeof data.lastMiFitnessSyncAt === 'number' && data.lastMiFitnessSyncAt >= 0
                ? data.lastMiFitnessSyncAt
                : currentPrefs.lastMiFitnessSyncAt,
            lastMiFitnessSyncSource:
              data.lastMiFitnessSyncSource === 'health_connect' || data.lastMiFitnessSyncSource === 'mi_fitness_csv'
                ? data.lastMiFitnessSyncSource
                : currentPrefs.lastMiFitnessSyncSource,
            languageCode: typeof data.languageCode === 'string' ? data.languageCode : currentPrefs.languageCode,
          };
          syncedPrefs = cloudPrefs;
          setPrefs(cloudPrefs);
          savePreferences(cloudPrefs);
        } else {
          try {
            await setDoc(userRef, buildUserCreatePayload(user, currentPrefs));
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, userPath);
          }
        }

        // Sync workouts
        const workoutsRef = collection(db, 'workouts');
        const q = query(workoutsRef, where('userId', '==', user.uid));
        let querySnap;
        try {
          querySnap = await getDocs(q);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'workouts');
        }

        if (!querySnap.empty) {
          const cloudWorkouts: WorkoutWithSets[] = querySnap.docs.map((d) => {
            const raw = d.data() as WorkoutWithSets;
            return {
              workoutLog: raw.workoutLog,
              sets: Array.isArray(raw.sets) ? raw.sets : [],
            };
          });
          const sorted = cloudWorkouts.sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
          setHistoryWorkouts(sorted);
          saveWorkoutsList(sorted);
          workoutsToPublish = sorted;
        } else {
          // Upload local workouts to cloud
          const local = loadWorkouts();
          workoutsToPublish = local;
          for (const w of local) {
            const workoutId = String(w.workoutLog.id);
            try {
              await setDoc(doc(db, 'workouts', workoutId), sanitizeWorkoutForCloud(w, user.uid));
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, `workouts/${workoutId}`);
            }
          }
        }

        // Sync Mi Fitness / Health Connect daily metrics
        const metricsRef = collection(db, 'healthMetrics');
        const metricsQuery = query(metricsRef, where('userId', '==', user.uid));
        let metricsSnap;
        try {
          metricsSnap = await getDocs(metricsQuery);
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'healthMetrics');
        }

        const localMetrics = loadHealthMetrics();
        if (!metricsSnap.empty) {
          const cloudMetrics = metricsSnap.docs.map((d) => d.data() as DailyHealthMetric);
          const { merged } = mergeHealthMetrics(localMetrics, cloudMetrics);
          setHealthMetrics(merged);
        } else if (localMetrics.length > 0) {
          for (const m of localMetrics.slice(0, 60)) {
            const metricDocId = `${user.uid}_${m.date}`.slice(0, 128);
            try {
              await setDoc(doc(db, 'healthMetrics', metricDocId), sanitizeHealthMetricForCloud(m, user.uid));
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, `healthMetrics/${metricDocId}`);
            }
          }
        }

        // Publish public profile, then load community leaderboard & activities
        await publishPublicProfile(user, syncedPrefs, workoutsToPublish);
        await Promise.all([fetchCommunity(), fetchActivities()]);
      } catch (err) {
        console.error('Firestore sync error on login:', err);
      }
    });
    return () => unsubscribe();
  }, [DEMO_ACTIVITIES, DEMO_COMMUNITY_PROFILES, fetchActivities, fetchCommunity, publishPublicProfile]);

  const updatePrefs = useCallback((updater: (prev: StoredPreferences) => StoredPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next);
      const user = auth.currentUser;
      if (user) {
        const userRef = doc(db, 'users', user.uid);
        const updatePayload: {
          targetBench: number;
          targetSquat: number;
          targetDeadlift: number;
          weightUnit: WeightUnit;
          bodyweightKg: number;
          bodyweightUpdatedAt?: number;
          lastMiFitnessSyncAt?: number;
          lastMiFitnessSyncSource?: HealthDataSource;
          updatedAt: string;
          languageCode?: string;
        } = {
          targetBench: next.target1RM,
          targetSquat: next.targetSquat1RM,
          targetDeadlift: next.targetDeadlift1RM,
          weightUnit: next.weightUnit,
          bodyweightKg: next.bodyweightKg,
          updatedAt: new Date().toISOString(),
        };
        if (typeof next.bodyweightUpdatedAt === 'number' && next.bodyweightUpdatedAt >= 0) {
          updatePayload.bodyweightUpdatedAt = next.bodyweightUpdatedAt;
        }
        if (typeof next.lastMiFitnessSyncAt === 'number' && next.lastMiFitnessSyncAt >= 0) {
          updatePayload.lastMiFitnessSyncAt = next.lastMiFitnessSyncAt;
        }
        if (next.lastMiFitnessSyncSource) {
          updatePayload.lastMiFitnessSyncSource = next.lastMiFitnessSyncSource;
        }
        if (next.languageCode) {
          updatePayload.languageCode = next.languageCode.slice(0, 16);
        }
        updateDoc(userRef, updatePayload).catch(async (err) => {
          // If document does not exist yet, create it cleanly
          const code = (err as { code?: string })?.code;
          if (code === 'not-found') {
            try {
              await setDoc(userRef, buildUserCreatePayload(user, next));
            } catch (createErr) {
              console.error('Failed to create user profile in Firestore:', createErr);
            }
          } else {
            console.error('Failed to sync prefs to Firestore:', err);
          }
        });
      }
      return next;
    });
  }, []);

  const updateTarget1RM = useCallback(
    (newTarget: number) => {
      if (!Number.isFinite(newTarget) || newTarget <= 0) return;
      updatePrefs((p) => ({ ...p, target1RM: newTarget }));
    },
    [updatePrefs],
  );

  const updateTargetSquat1RM = useCallback(
    (newTarget: number) => {
      if (!Number.isFinite(newTarget) || newTarget <= 0) return;
      updatePrefs((p) => ({ ...p, targetSquat1RM: newTarget }));
    },
    [updatePrefs],
  );

  const updateTargetDeadlift1RM = useCallback(
    (newTarget: number) => {
      if (!Number.isFinite(newTarget) || newTarget <= 0) return;
      updatePrefs((p) => ({ ...p, targetDeadlift1RM: newTarget }));
    },
    [updatePrefs],
  );

  const convertActiveWorkoutToUnit = useCallback((nextUnit: WeightUnit) => {
    setActiveWorkout((current) => {
      if (!current || current.unit === nextUnit) return current;
      const fromUnit = current.unit;
      const convertedTarget1RM = Math.max(1, RankingEngine.convertWeight(current.target1RM, fromUnit, nextUnit, 1));
      return {
        ...current,
        unit: nextUnit,
        target1RM: convertedTarget1RM,
        sessionTemplate: {
          ...current.sessionTemplate,
          subtitle: current.sessionTemplate.subtitle.startsWith('Target 1RM:')
            ? `Target 1RM: ${convertedTarget1RM} ${nextUnit}`
            : current.sessionTemplate.subtitle,
          goal: current.sessionTemplate.goal.startsWith('Build to peak goal of')
            ? `Build to peak goal of ${convertedTarget1RM} ${nextUnit}`
            : current.sessionTemplate.goal,
        },
        exercises: current.exercises.map((ex) => ({
          ...ex,
          calculatedTargetWeight:
            ex.calculatedTargetWeight > 0
              ? RankingEngine.convertWeight(ex.calculatedTargetWeight, fromUnit, nextUnit, 0.5)
              : 0,
          sets: ex.sets.map((s) => ({
            ...s,
            targetWeight: s.targetWeight > 0 ? RankingEngine.convertWeight(s.targetWeight, fromUnit, nextUnit, 0.5) : 0,
            actualWeight: s.actualWeight > 0 ? RankingEngine.convertWeight(s.actualWeight, fromUnit, nextUnit, 0.5) : 0,
          })),
        })),
      };
    });
  }, []);

  const updateWeightUnit = useCallback(
    (unit: WeightUnit) => {
      updatePrefs((p) => {
        if (p.weightUnit === unit) return p;
        return {
          ...p,
          weightUnit: unit,
          target1RM: Math.max(1, RankingEngine.convertWeight(p.target1RM, p.weightUnit, unit, 1)),
          targetSquat1RM: Math.max(1, RankingEngine.convertWeight(p.targetSquat1RM, p.weightUnit, unit, 1)),
          targetDeadlift1RM: Math.max(1, RankingEngine.convertWeight(p.targetDeadlift1RM, p.weightUnit, unit, 1)),
        };
      });
      convertActiveWorkoutToUnit(unit);
    },
    [convertActiveWorkoutToUnit, updatePrefs],
  );

  const updateTargetsAndUnit = useCallback(
    ({ bench, squat, deadlift, unit }: { bench: number; squat: number; deadlift: number; unit: WeightUnit }) => {
      updatePrefs((p) => ({
        ...p,
        target1RM: Number.isFinite(bench) && bench > 0 ? bench : p.target1RM,
        targetSquat1RM: Number.isFinite(squat) && squat > 0 ? squat : p.targetSquat1RM,
        targetDeadlift1RM: Number.isFinite(deadlift) && deadlift > 0 ? deadlift : p.targetDeadlift1RM,
        weightUnit: unit,
      }));
      convertActiveWorkoutToUnit(unit);
    },
    [convertActiveWorkoutToUnit, updatePrefs],
  );

  const setLanguage = useCallback(
    (lang: AppLanguage) => {
      updatePrefs((p) => ({ ...p, languageCode: lang.code }));
    },
    [updatePrefs],
  );

  const updateBodyweightKg = useCallback(
    (kg: number) => {
      if (!Number.isFinite(kg) || kg < 20.0 || kg > 400.0) return;
      const now = Date.now();
      updatePrefs((p) => ({ ...p, bodyweightKg: kg, bodyweightUpdatedAt: now }));
    },
    [updatePrefs],
  );

  const clearMiFitnessError = useCallback(() => {
    setMiFitnessError(null);
  }, []);

  const applySyncPayload = useCallback(
    async (payload: MiFitnessSyncPayload): Promise<MiFitnessImportSummary> => {
      const currentMetrics = healthMetricsRef.current;
      const { merged, changed } = mergeHealthMetrics(currentMetrics, payload.dailyMetrics);
      setHealthMetrics(merged);

      const currentPrefs = prefsRef.current;
      const { workouts: nextWorkouts, added, updated, changedWorkouts } = mergeImportedCardioWorkouts(
        historyWorkoutsRef.current,
        payload.cardioWorkouts,
        currentPrefs.weightUnit,
        currentPrefs.target1RM,
      );
      if (changedWorkouts.length > 0) {
        setHistoryWorkouts(nextWorkouts);
      }

      // Check newest bodyweight record across payload & merged metrics
      let syncedBodyweightKg: number | null = null;
      let candidateWeightKg = payload.latestWeightKg;
      let candidateWeightTs = payload.latestWeightTimestamp;
      if (candidateWeightKg === undefined) {
        for (const m of merged) {
          if (typeof m.weightKg === 'number' && m.weightKg >= 20 && m.weightKg <= 400) {
            candidateWeightKg = m.weightKg;
            candidateWeightTs = m.weightTimestamp ?? Date.parse(`${m.date}T12:00:00`);
            break;
          }
        }
      }

      const incomingBwTs = candidateWeightTs ?? payload.syncedAt;
      const shouldUpdateBw =
        typeof candidateWeightKg === 'number' &&
        candidateWeightKg >= 20 &&
        candidateWeightKg <= 400 &&
        (currentPrefs.bodyweightUpdatedAt === null || incomingBwTs >= currentPrefs.bodyweightUpdatedAt);

      if (shouldUpdateBw && candidateWeightKg !== undefined) {
        syncedBodyweightKg = Math.round(candidateWeightKg * 10) / 10;
      }

      updatePrefs((p) => ({
        ...p,
        ...(syncedBodyweightKg !== null
          ? { bodyweightKg: syncedBodyweightKg, bodyweightUpdatedAt: incomingBwTs }
          : {}),
        lastMiFitnessSyncAt: payload.syncedAt,
        lastMiFitnessSyncSource: payload.source,
      }));

      const user = auth.currentUser;
      if (user) {
        for (const m of changed.slice(0, 90)) {
          const metricId = `${user.uid}_${m.date}`.slice(0, 128);
          setDoc(doc(db, 'healthMetrics', metricId), sanitizeHealthMetricForCloud(m, user.uid)).catch((err) => {
            try {
              handleFirestoreError(err, OperationType.WRITE, `healthMetrics/${metricId}`);
            } catch (loggedErr) {
              console.error('Failed saving health metric:', loggedErr);
            }
          });
        }

        for (const w of changedWorkouts.slice(0, 60)) {
          const workoutId = String(w.workoutLog.id);
          setDoc(doc(db, 'workouts', workoutId), sanitizeWorkoutForCloud(w, user.uid)).catch((err) => {
            try {
              handleFirestoreError(err, OperationType.WRITE, `workouts/${workoutId}`);
            } catch (loggedErr) {
              console.error('Failed saving imported workout:', loggedErr);
            }
          });
        }

        if (syncedBodyweightKg !== null) {
          publishPublicProfile(
            user,
            { ...currentPrefs, bodyweightKg: syncedBodyweightKg },
            nextWorkouts,
          );
        }
      }

      const summary: MiFitnessImportSummary = {
        source: payload.source,
        daysImported: payload.dailyMetrics.length,
        cardioAdded: added,
        cardioUpdated: updated,
        syncedBodyweightKg,
        syncedAt: payload.syncedAt,
      };
      setLastImportSummary(summary);
      setMiFitnessError(null);
      return summary;
    },
    [publishPublicProfile, updatePrefs],
  );

  const importMiFitnessFiles = useCallback(
    async (files: FileList | File[]): Promise<MiFitnessImportSummary> => {
      setMiFitnessSyncing(true);
      setMiFitnessError(null);
      try {
        const report = await parseMiFitnessFiles(files);
        return await applySyncPayload(report.payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to import Mi Fitness file.';
        setMiFitnessError(msg);
        throw err;
      } finally {
        setMiFitnessSyncing(false);
      }
    },
    [applySyncPayload],
  );

  const syncHealthConnect = useCallback(
    async (daysBack = 30): Promise<MiFitnessImportSummary> => {
      setMiFitnessSyncing(true);
      setMiFitnessError(null);
      try {
        const payload = await syncFromHealthConnect(daysBack);
        return await applySyncPayload(payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to sync Health Connect.';
        setMiFitnessError(msg);
        throw err;
      } finally {
        setMiFitnessSyncing(false);
      }
    },
    [applySyncPayload],
  );

  const stopTimer = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    setIsTimerRunning(false);
    setTimerSecondsRemaining(0);
    setTimerTotalSeconds(0);
  }, []);

  const startTimer = useCallback((durationSeconds: number) => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
    }
    setTimerTotalSeconds(durationSeconds);
    setTimerSecondsRemaining(durationSeconds);
    setIsTimerRunning(true);

    timerIntervalRef.current = window.setInterval(() => {
      setTimerSecondsRemaining((prev) => {
        if (prev <= 1) {
          if (timerIntervalRef.current !== null) {
            window.clearInterval(timerIntervalRef.current);
            timerIntervalRef.current = null;
          }
          setIsTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  useEffect(() => {
    return () => {
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
      }
    };
  }, []);

  const applyPrefillToExercises = useCallback(
    (exercises: ActiveExerciseState[], unit: WeightUnit): ActiveExerciseState[] => {
      return exercises.map((exercise) => {
        if (exercise.template.targetPercent > 0.0) return exercise;
        const lastSets = findLastExerciseSets(historyWorkouts, exercise.template.name);
        if (lastSets.length === 0) return exercise;
        const convertedWeights = lastSets.map((s) => {
          const kg = RankingEngine.toKg(s.weight, s.unit);
          return Math.round(RankingEngine.fromKg(kg, unit) * 2.0) / 2.0;
        });
        const peakWeight = Math.max(...convertedWeights);
        return {
          ...exercise,
          calculatedTargetWeight: peakWeight,
          sets: exercise.sets.map((set, idx) => {
            if (set.isCompleted || set.actualWeight !== 0.0) return set;
            const pastIdx = Math.min(idx, convertedWeights.length - 1);
            const setWeight = convertedWeights[pastIdx];
            const pastReps = lastSets[pastIdx].reps;
            return {
              ...set,
              targetWeight: setWeight,
              actualWeight: setWeight,
              actualReps: pastReps > 0 && !exercise.template.isStaticHold ? pastReps : set.actualReps,
            };
          }),
        };
      });
    },
    [historyWorkouts],
  );

  const beginWorkout = useCallback(
    (template: WorkoutSessionTemplate, exercises: ActiveExerciseState[], target1RMValue: number) => {
      stopTimer();
      const prefilled = applyPrefillToExercises(exercises, prefs.weightUnit);
      setActiveWorkout({
        sessionTemplate: template,
        target1RM: target1RMValue,
        unit: prefs.weightUnit,
        exercises: prefilled,
        startTimeMillis: Date.now(),
        isFinished: false,
      });
    },
    [applyPrefillToExercises, prefs.weightUnit, stopTimer],
  );

  const startSplitDay = useCallback(
    (splitId: string, dayIndex: number) => {
      const split = Splits.findSplit(splitId);
      if (!split) return;
      const day = split.days[dayIndex];
      if (!day) return;

      const templates: ExerciseTemplate[] = [];
      day.exercises.forEach((entry, index) => {
        const item = ExerciseLibrary.getById(entry.exerciseId);
        if (!item) return;
        templates.push({
          id: `${split.id}_${dayIndex}_${index}`,
          name: item.name,
          targetPercent: 0.0,
          targetReps: entry.repsMax,
          targetDurationSeconds: entry.durationSeconds,
          totalSets: entry.sets,
          isStaticHold: item.isTimed,
          repRange: item.isTimed ? null : entry.repRange,
        });
      });

      const session: WorkoutSessionTemplate = {
        id: 0,
        title: `${split.name} - ${day.name}`,
        subtitle: day.focus,
        goal: day.focus.toLowerCase(),
        exercises: templates,
      };
      beginWorkout(
        session,
        templates.map((t) => buildActiveExercise(t, 0.0)),
        prefs.target1RM,
      );
    },
    [beginWorkout, prefs.target1RM],
  );

  const startQuickWorkout = useCallback(
    (exerciseId: string | null = null) => {
      const item = exerciseId ? ExerciseLibrary.getById(exerciseId) : undefined;
      const session: WorkoutSessionTemplate = {
        id: 0,
        title: item?.name ?? 'Quick Workout',
        subtitle: 'Freestyle',
        goal: 'train what you want',
        exercises: [],
      };
      const initialExercises: ActiveExerciseState[] = [];
      if (item) {
        const holdSeconds = item.isTimed ? (item.id === 'ex_static_hold' ? 30 : 45) : 0;
        const tpl: ExerciseTemplate = {
          id: `${item.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          targetPercent: 0.0,
          targetReps: item.defaultReps,
          targetDurationSeconds: holdSeconds,
          totalSets: item.defaultSets,
          isStaticHold: item.isTimed,
        };
        initialExercises.push(buildActiveExercise(tpl, 0.0));
      }
      beginWorkout(session, initialExercises, prefs.target1RM);
    },
    [beginWorkout, prefs.target1RM],
  );

  const startLiftGoalWorkout = useCallback(
    (liftKind: TargetLiftKind) => {
      stopTimer();
      let exerciseId = 'ex_bench';
      let exerciseName = 'Bench Press';
      let targetGoal = prefs.target1RM;
      if (liftKind === 'squat') {
        exerciseId = 'ex_squat';
        exerciseName = 'Barbell Squat';
        targetGoal = prefs.targetSquat1RM;
      } else if (liftKind === 'deadlift') {
        exerciseId = 'ex_deadlift';
        exerciseName = 'Deadlift';
        targetGoal = prefs.targetDeadlift1RM;
      }

      const item = ExerciseLibrary.getById(exerciseId);
      const tpl: ExerciseTemplate = {
        id: `${exerciseId}_goal_${Date.now()}`,
        name: item?.name ?? exerciseName,
        targetPercent: 0.0,
        targetReps: 5,
        targetDurationSeconds: 0,
        totalSets: 6,
        isStaticHold: false,
      };

      const recentStats = estimateRecentLift1RM(historyWorkouts, liftKind, prefs.weightUnit);
      const working1RM = recentStats ? recentStats.est1RM : targetGoal;
      const barWeight = prefs.weightUnit === 'lbs' ? 45 : 20;
      const minPairIncrement = 5; // Smallest plate = 2.5 per side (5 total)
      const roundToPlate = (w: number) =>
        Math.max(barWeight, barWeight + Math.round((w - barWeight) / minPairIncrement) * minPairIncrement);
      const w1 = roundToPlate(working1RM * 0.50);
      const w2 = roundToPlate(working1RM * 0.70);
      const w3 = roundToPlate(working1RM * 0.80);
      const t1 = roundToPlate(working1RM * 0.875);
      const t2 = roundToPlate(working1RM * 0.925);
      const b1 = roundToPlate(working1RM * 0.75);

      const sets: ExerciseSetState[] = [
        { setIndex: 1, targetWeight: w1, targetReps: 8, actualWeight: w1, actualReps: 8, isCompleted: false, durationSeconds: 0 },
        { setIndex: 2, targetWeight: w2, targetReps: 5, actualWeight: w2, actualReps: 5, isCompleted: false, durationSeconds: 0 },
        { setIndex: 3, targetWeight: w3, targetReps: 3, actualWeight: w3, actualReps: 3, isCompleted: false, durationSeconds: 0 },
        { setIndex: 4, targetWeight: t1, targetReps: 3, actualWeight: t1, actualReps: 3, isCompleted: false, durationSeconds: 0 },
        { setIndex: 5, targetWeight: t2, targetReps: 1, actualWeight: t2, actualReps: 1, isCompleted: false, durationSeconds: 0 },
        { setIndex: 6, targetWeight: b1, targetReps: 8, actualWeight: b1, actualReps: 8, isCompleted: false, durationSeconds: 0 },
      ];

      const activeEx: ActiveExerciseState = {
        template: tpl,
        calculatedTargetWeight: recentStats ? recentStats.bestRecentWeight : t1,
        sets,
      };

      const session: WorkoutSessionTemplate = {
        id: 0,
        title: `${exerciseName} Peak Goal Session`,
        subtitle: `Target 1RM: ${targetGoal} ${prefs.weightUnit}`,
        goal: `Build to peak goal of ${targetGoal} ${prefs.weightUnit}`,
        exercises: [tpl],
      };

      setActiveWorkout({
        sessionTemplate: session,
        target1RM: targetGoal,
        unit: prefs.weightUnit,
        exercises: [activeEx],
        startTimeMillis: Date.now(),
        isFinished: false,
      });
    },
    [historyWorkouts, prefs.target1RM, prefs.targetSquat1RM, prefs.targetDeadlift1RM, prefs.weightUnit, stopTimer],
  );

  const addExercise = useCallback(
    (item: ExerciseItem) => {
      const holdSeconds = item.isTimed ? (item.id === 'ex_static_hold' ? 30 : 45) : 0;
      const template: ExerciseTemplate = {
        id: `${item.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: item.name,
        targetPercent: 0.0,
        targetReps: item.defaultReps,
        targetDurationSeconds: holdSeconds,
        totalSets: item.defaultSets,
        isStaticHold: item.isTimed,
      };
      setActiveWorkout((current) => {
        if (!current) return current;
        const raw = buildActiveExercise(template, 0.0);
        const [prefilled] = applyPrefillToExercises([raw], current.unit);
        return { ...current, exercises: [...current.exercises, prefilled] };
      });
    },
    [applyPrefillToExercises],
  );

  const removeExercise = useCallback((exerciseIndex: number) => {
    setActiveWorkout((current) => {
      if (!current || exerciseIndex < 0 || exerciseIndex >= current.exercises.length) return current;
      return {
        ...current,
        exercises: current.exercises.filter((_, idx) => idx !== exerciseIndex),
      };
    });
  }, []);

  const addSet = useCallback((exerciseIndex: number) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) => {
          if (idx !== exerciseIndex) return ex;
          const last = ex.sets[ex.sets.length - 1];
          const newSet: ExerciseSetState = {
            setIndex: ex.sets.length + 1,
            targetWeight: last?.targetWeight ?? 0.0,
            targetReps: last?.targetReps ?? ex.template.targetReps,
            actualWeight: last?.actualWeight ?? 0.0,
            actualReps: last?.actualReps ?? ex.template.targetReps,
            isCompleted: false,
            durationSeconds: last?.durationSeconds ?? ex.template.targetDurationSeconds,
            accessories: last?.accessories ? [...last.accessories] : undefined,
          };
          return { ...ex, sets: [...ex.sets, newSet] };
        }),
      };
    });
  }, []);

  const removeSet = useCallback((exerciseIndex: number, setIndex: number) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) => {
          if (idx !== exerciseIndex) return ex;
          if (ex.sets.length <= 1 || setIndex < 0 || setIndex >= ex.sets.length) return ex;
          const remaining = ex.sets
            .filter((_, sIdx) => sIdx !== setIndex)
            .map((set, newIdx) => ({ ...set, setIndex: newIdx + 1 }));
          return { ...ex, sets: remaining };
        }),
      };
    });
  }, []);

  const toggleSetCompletion = useCallback((exerciseIndex: number, setIndex: number) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) =>
          idx !== exerciseIndex
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((set, sIdx) =>
                  sIdx !== setIndex ? set : { ...set, isCompleted: !set.isCompleted },
                ),
              },
        ),
      };
    });
  }, []);

  const updateSetWeight = useCallback((exerciseIndex: number, setIndex: number, weight: number) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) =>
          idx !== exerciseIndex
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((set, sIdx) =>
                  sIdx !== setIndex ? set : { ...set, actualWeight: weight },
                ),
              },
        ),
      };
    });
  }, []);

  const updateSetReps = useCallback((exerciseIndex: number, setIndex: number, reps: number) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) =>
          idx !== exerciseIndex
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((set, sIdx) =>
                  sIdx !== setIndex ? set : { ...set, actualReps: reps },
                ),
              },
        ),
      };
    });
  }, []);

  const updateSetRpe = useCallback(
    (exerciseIndex: number, setIndex: number, rpe: number | undefined) => {
      const normalized =
        typeof rpe === 'number' && Number.isFinite(rpe) && rpe >= 1 && rpe <= 10
          ? Math.round(rpe * 2) / 2
          : undefined;
      setActiveWorkout((current) => {
        if (!current) return current;
        return {
          ...current,
          exercises: current.exercises.map((ex, idx) =>
            idx !== exerciseIndex
              ? ex
              : {
                  ...ex,
                  sets: ex.sets.map((set, sIdx) =>
                    sIdx !== setIndex ? set : { ...set, rpe: normalized },
                  ),
                },
          ),
        };
      });
    },
    [],
  );

  const toggleSetAccessory = useCallback((exerciseIndex: number, setIndex: number, accessory: LiftingAccessory) => {
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) =>
          idx !== exerciseIndex
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((set, sIdx) => {
                  if (sIdx !== setIndex) return set;
                  const currentAccs = set.accessories ?? [];
                  const exists = currentAccs.includes(accessory);
                  const nextAccs = exists
                    ? currentAccs.filter((a) => a !== accessory)
                    : [...currentAccs, accessory];
                  return { ...set, accessories: nextAccs };
                }),
              },
        ),
      };
    });
  }, []);

  const applyExerciseAccessories = useCallback((exerciseIndex: number, accessories: LiftingAccessory[]) => {
    const clean = Array.from(new Set(accessories.map((a) => a.trim()).filter(Boolean))).slice(0, 16);
    setActiveWorkout((current) => {
      if (!current) return current;
      return {
        ...current,
        exercises: current.exercises.map((ex, idx) =>
          idx !== exerciseIndex
            ? ex
            : {
                ...ex,
                sets: ex.sets.map((set) => ({
                  ...set,
                  accessories: [...clean],
                })),
              },
        ),
      };
    });
  }, []);

  const addCustomAccessory = useCallback((name: string) => {
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    setCustomAccessories((prev) => {
      const exists = prev.some((item) => item.toLowerCase() === clean.toLowerCase());
      if (exists) return prev;
      const next = [...prev, clean];
      saveCustomAccessories(next);
      return next;
    });
  }, []);

  const finishWorkout = useCallback(
    (onSaved: () => void) => {
      if (!activeWorkout) return;
      stopTimer();

      const hasCompletedSet = activeWorkout.exercises.some((ex) => ex.sets.some((s) => s.isCompleted));
      if (!hasCompletedSet) {
        setActiveWorkout(null);
        onSaved();
        return;
      }

      const durationSeconds = Math.max(0, Math.floor((Date.now() - activeWorkout.startTimeMillis) / 1000));
      const setLogs = activeWorkout.exercises.flatMap((ex) =>
        ex.sets.map((set) => ({
          exerciseName: ex.template.name,
          setIndex: set.setIndex,
          targetWeight: set.targetWeight,
          targetReps: set.targetReps,
          actualWeight: set.actualWeight,
          actualReps: set.actualReps,
          isCompleted: set.isCompleted,
          ...(typeof set.rpe === 'number' && Number.isFinite(set.rpe) ? { rpe: set.rpe } : {}),
          accessories: set.accessories ?? [],
        })),
      );

      const nextWorkouts = insertWorkout(
        historyWorkouts,
        {
          sessionId: activeWorkout.sessionTemplate.id,
          sessionTitle: activeWorkout.sessionTemplate.title,
          target1RM: activeWorkout.target1RM,
          unit: activeWorkout.unit,
          timestamp: Date.now(),
          totalDurationSeconds: durationSeconds,
          isCompleted: true,
        },
        setLogs,
      );

      setHistoryWorkouts(nextWorkouts);

      // Save to Firestore if signed in
      const user = auth.currentUser;
      if (user && nextWorkouts.length > 0) {
        const latest = nextWorkouts[0];
        const workoutId = String(latest.workoutLog.id);
        setDoc(doc(db, 'workouts', workoutId), sanitizeWorkoutForCloud(latest, user.uid)).catch((err) => {
          console.error('Failed to save workout to Firestore:', err);
        });
        publishPublicProfile(user, prefs, nextWorkouts);
        publishActivity(user, `completed workout session "${activeWorkout.sessionTemplate.title}"`);
      }

      setActiveWorkout(null);
      onSaved();
    },
    [activeWorkout, historyWorkouts, prefs, publishActivity, publishPublicProfile, stopTimer],
  );

  const cancelWorkout = useCallback(() => {
    stopTimer();
    setActiveWorkout(null);
  }, [stopTimer]);

  const deleteWorkoutLog = useCallback((logId: number) => {
    const nextWorkouts = deleteWorkoutById(historyWorkouts, logId);
    setHistoryWorkouts(nextWorkouts);

    const user = auth.currentUser;
    if (user) {
      deleteDoc(doc(db, 'workouts', String(logId))).catch((err) =>
        console.error('Failed to delete workout from Firestore:', err),
      );
    }
  }, [historyWorkouts]);

  const bestBenchLifted = useMemo(
    () => computeBestBenchLifted(historyWorkouts, prefs.weightUnit),
    [historyWorkouts, prefs.weightUnit],
  );
  const bestSquatLifted = useMemo(
    () => computeBestSquatLifted(historyWorkouts, prefs.weightUnit),
    [historyWorkouts, prefs.weightUnit],
  );
  const bestDeadliftLifted = useMemo(
    () => computeBestDeadliftLifted(historyWorkouts, prefs.weightUnit),
    [historyWorkouts, prefs.weightUnit],
  );
  const totalWorkoutsCompleted = historyWorkouts.length;

  const muscleRanks = useMemo(() => {
    const sets: LoggedSet[] = historyWorkouts.flatMap((w) =>
      w.sets
        .filter((s) => s.isCompleted)
        .map((s) => ({
          exerciseName: s.exerciseName,
          weightKg: RankingEngine.toKg(s.actualWeight, w.workoutLog.unit),
          reps: s.actualReps,
        })),
    );
    return RankingEngine.calculate(sets, prefs.bodyweightKg);
  }, [historyWorkouts, prefs.bodyweightKg]);

  const overallRank = useMemo(() => RankingEngine.overall(muscleRanks), [muscleRanks]);

  const value: WorkoutContextValue = {
    target1RM: prefs.target1RM,
    targetSquat1RM: prefs.targetSquat1RM,
    targetDeadlift1RM: prefs.targetDeadlift1RM,
    weightUnit: prefs.weightUnit,
    bodyweightKg: prefs.bodyweightKg,
    bodyweightUpdatedAt: prefs.bodyweightUpdatedAt,
    lastMiFitnessSyncAt: prefs.lastMiFitnessSyncAt,
    lastMiFitnessSyncSource: prefs.lastMiFitnessSyncSource,
    healthMetrics,
    latestHealthMetric,
    healthConnectAvailability,
    miFitnessSyncing,
    miFitnessError,
    lastImportSummary,
    language,
    historyWorkouts,
    bestBenchLifted,
    bestSquatLifted,
    bestDeadliftLifted,
    totalWorkoutsCompleted,
    muscleRanks,
    overallRank,
    activeWorkout,
    communityProfiles,
    activities,
    followingUids,
    toggleFollow,
    customAccessories,
    timerSecondsRemaining,
    timerTotalSeconds,
    isTimerRunning,
    updateTarget1RM,
    updateTargetSquat1RM,
    updateTargetDeadlift1RM,
    updateWeightUnit,
    updateTargetsAndUnit,
    setLanguage,
    updateBodyweightKg,
    importMiFitnessFiles,
    syncHealthConnect,
    clearMiFitnessError,
    startSplitDay,
    startQuickWorkout,
    startLiftGoalWorkout,
    addExercise,
    removeExercise,
    addSet,
    removeSet,
    toggleSetCompletion,
    updateSetWeight,
    updateSetReps,
    updateSetRpe,
    toggleSetAccessory,
    applyExerciseAccessories,
    addCustomAccessory,
    startTimer,
    stopTimer,
    finishWorkout,
    cancelWorkout,
    deleteWorkoutLog,
  };

  return <WorkoutContext.Provider value={value}>{children}</WorkoutContext.Provider>;
};

export function useWorkout(): WorkoutContextValue {
  const ctx = useContext(WorkoutContext);
  if (!ctx) {
    throw new Error('useWorkout must be used within WorkoutProvider');
  }
  return ctx;
}
