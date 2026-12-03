export enum MuscleGroup {
  CHEST = 'CHEST',
  SHOULDERS = 'SHOULDERS',
  BICEPS = 'BICEPS',
  TRICEPS = 'TRICEPS',
  FOREARMS = 'FOREARMS',
  CORE = 'CORE',
  TRAPS = 'TRAPS',
  LATS = 'LATS',
  LOWER_BACK = 'LOWER_BACK',
  GLUTES = 'GLUTES',
  QUADS = 'QUADS',
  HAMSTRINGS = 'HAMSTRINGS',
  CALVES = 'CALVES',
}

export const MUSCLE_DISPLAY_NAMES: Record<MuscleGroup, string> = {
  [MuscleGroup.CHEST]: 'Chest',
  [MuscleGroup.SHOULDERS]: 'Shoulders',
  [MuscleGroup.BICEPS]: 'Biceps',
  [MuscleGroup.TRICEPS]: 'Triceps',
  [MuscleGroup.FOREARMS]: 'Forearms',
  [MuscleGroup.CORE]: 'Core',
  [MuscleGroup.TRAPS]: 'Traps',
  [MuscleGroup.LATS]: 'Lats',
  [MuscleGroup.LOWER_BACK]: 'Lower Back',
  [MuscleGroup.GLUTES]: 'Glutes',
  [MuscleGroup.QUADS]: 'Quads',
  [MuscleGroup.HAMSTRINGS]: 'Hamstrings',
  [MuscleGroup.CALVES]: 'Calves',
};

export const ALL_MUSCLE_GROUPS: MuscleGroup[] = [
  MuscleGroup.CHEST,
  MuscleGroup.SHOULDERS,
  MuscleGroup.BICEPS,
  MuscleGroup.TRICEPS,
  MuscleGroup.FOREARMS,
  MuscleGroup.CORE,
  MuscleGroup.TRAPS,
  MuscleGroup.LATS,
  MuscleGroup.LOWER_BACK,
  MuscleGroup.GLUTES,
  MuscleGroup.QUADS,
  MuscleGroup.HAMSTRINGS,
  MuscleGroup.CALVES,
];

export enum RankTier {
  UNRANKED = 'UNRANKED',
  IRON = 'IRON',
  BRONZE = 'BRONZE',
  SILVER = 'SILVER',
  GOLD = 'GOLD',
  PLATINUM = 'PLATINUM',
  DIAMOND = 'DIAMOND',
  MASTER = 'MASTER',
  LEGEND = 'LEGEND',
}

export interface RankTierInfo {
  tier: RankTier;
  displayName: string;
  minScore: number;
  color: string;
  next: RankTier | null;
}

export interface ExerciseItem {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  description: string;
  secondaryMuscles: MuscleGroup[];
  strengthRef: number;
  bodyweightFactor: number;
  isTimed: boolean;
  defaultSets: number;
  defaultReps: number;
}

export interface ExerciseTemplate {
  id: string;
  name: string;
  targetPercent: number;
  targetReps: number;
  targetDurationSeconds: number;
  totalSets: number;
  isStaticHold: boolean;
  repRange?: string | null;
}

export interface WorkoutSessionTemplate {
  id: number;
  title: string;
  subtitle: string;
  goal: string;
  exercises: ExerciseTemplate[];
}

export interface SplitExercise {
  exerciseId: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  durationSeconds: number;
  repRange: string;
}

export interface SplitDay {
  name: string;
  focus: string;
  exercises: SplitExercise[];
}

export interface WorkoutSplit {
  id: string;
  name: string;
  tagline: string;
  level: string;
  goal: string;
  daysPerWeek: number;
  days: SplitDay[];
}

export type LiftingAccessory = string;

export const ALL_LIFTING_ACCESSORIES: string[] = [
  'Belt',
  'Wrist Wraps',
  'Elbow Wraps',
  'Elbow Sleeves',
  'Knee Wraps',
  'Knee Sleeves',
  'Lifting Straps',
  'Singlet',
  'Lifting Shoes',
  'Chalk',
  'Smelling Salts',
  'Bench Shirt',
  'Squat Suit',
  'Deadlift Suit',
];

export interface ExerciseSetState {
  setIndex: number;
  targetWeight: number;
  targetReps: number;
  actualWeight: number;
  actualReps: number;
  isCompleted: boolean;
  durationSeconds: number;
  rpe?: number;
  accessories?: LiftingAccessory[];
}

export interface ActiveExerciseState {
  template: ExerciseTemplate;
  calculatedTargetWeight: number;
  sets: ExerciseSetState[];
}

export interface ActiveWorkoutState {
  sessionTemplate: WorkoutSessionTemplate;
  target1RM: number;
  unit: WeightUnit;
  exercises: ActiveExerciseState[];
  startTimeMillis: number;
  isFinished: boolean;
}

export type WeightUnit = 'kg' | 'lbs';

export type HealthDataSource = 'health_connect' | 'mi_fitness_csv';
export type WorkoutSource = 'manual' | 'mi_fitness' | 'health_connect';
export type HealthConnectAvailability =
  | 'available'
  | 'needs_install'
  | 'needs_update'
  | 'unsupported'
  | 'web_only';

export type HealthConnectPermissionType =
  | 'steps'
  | 'sleep'
  | 'heartRate'
  | 'restingHeartRate'
  | 'activeCalories'
  | 'weight'
  | 'exercise';

export interface HealthConnectPermissionStatus {
  availability: HealthConnectAvailability;
  grantedCount: number;
  totalCount: number;
  allGranted: boolean;
  hasCorePermissions: boolean;
  grantedTypes: HealthConnectPermissionType[];
}

export interface CardioMetrics {
  sportType: string;
  distanceMeters?: number;
  caloriesBurned?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  steps?: number;
}

export interface WorkoutLogEntity {
  id: number;
  sessionId: number;
  sessionTitle: string;
  target1RM: number;
  unit: WeightUnit;
  timestamp: number;
  totalDurationSeconds: number;
  isCompleted: boolean;
  source?: WorkoutSource;
  externalId?: string;
  cardioMetrics?: CardioMetrics;
}

export interface DailyHealthMetric {
  date: string; // YYYY-MM-DD
  sleepMinutes?: number;
  deepSleepMinutes?: number;
  remSleepMinutes?: number;
  lightSleepMinutes?: number;
  sleepScore?: number;
  restingHeartRate?: number;
  avgHeartRate?: number;
  latestHeartRate?: number;
  latestHeartRateTimestamp?: number;
  steps?: number;
  activeCalories?: number;
  weightKg?: number;
  weightTimestamp?: number;
  source: HealthDataSource;
  updatedAt: number;
}

export interface ImportedCardioWorkout {
  externalId: string;
  title: string;
  sportType: string;
  timestamp: number;
  durationSeconds: number;
  distanceMeters?: number;
  caloriesBurned?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  steps?: number;
  source: 'mi_fitness' | 'health_connect';
}

export interface MiFitnessSyncPayload {
  dailyMetrics: DailyHealthMetric[];
  cardioWorkouts: ImportedCardioWorkout[];
  latestWeightKg?: number;
  latestWeightTimestamp?: number;
  source: HealthDataSource;
  syncedAt: number;
}

export interface MiFitnessImportSummary {
  source: HealthDataSource;
  daysImported: number;
  cardioAdded: number;
  cardioUpdated: number;
  syncedBodyweightKg: number | null;
  syncedAt: number;
}

export interface ExerciseSetLogEntity {
  id: number;
  workoutLogId: number;
  exerciseName: string;
  setIndex: number;
  targetWeight: number;
  targetReps: number;
  actualWeight: number;
  actualReps: number;
  isCompleted: boolean;
  rpe?: number;
  accessories?: LiftingAccessory[];
}

export interface WorkoutWithSets {
  workoutLog: WorkoutLogEntity;
  sets: ExerciseSetLogEntity[];
}

export interface LastLift {
  weight: number;
  unit: WeightUnit;
}

export interface LoggedSet {
  exerciseName: string;
  weightKg: number;
  reps: number;
}

export interface MuscleRankInfo {
  muscleGroup: MuscleGroup;
  tier: RankTier;
  score: number;
  progress: number;
  bestLiftName: string | null;
  bestLiftWeightKg: number;
  bestLiftReps: number;
  bestEstimated1RmKg: number;
  totalVolumeKg: number;
  setsLogged: number;
  nextTier: RankTier | null;
}

export interface OverallRank {
  tier: RankTier;
  score: number;
  progress: number;
}

export type AppLanguageCode = 'en' | 'ar';

export interface AppLanguage {
  code: AppLanguageCode;
  nativeName: string;
  isRtl: boolean;
}

export interface PublicProfileEntity {
  uid: string;
  displayName?: string;
  photoURL?: string;
  bodyweightKg?: number;
  bestBench?: number;
  bestSquat?: number;
  bestDeadlift?: number;
  updatedAt: string;
}

export interface ActivityEntity {
  id: string;
  uid: string;
  displayName?: string;
  photoURL?: string;
  message: string;
  timestamp: number;
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface AdviceNotificationSettings {
  enabled: boolean;
  notifyAfterWorkout: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string; // HH:mm
}

export type AppRoute = 'home' | 'splits' | 'split-detail' | 'muscles' | 'exercises' | 'session' | 'history' | 'community' | 'account';
