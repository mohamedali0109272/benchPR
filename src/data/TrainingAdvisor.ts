import { arabicExercises, muscleNameArabic } from '../i18n/ArabicData';
import {
  ALL_MUSCLE_GROUPS,
  DailyHealthMetric,
  MUSCLE_DISPLAY_NAMES,
  MuscleGroup,
  MuscleRankInfo,
  WeightUnit,
  WorkoutWithSets,
} from '../types/models';
import { ExerciseLibrary } from './ExerciseLibrary';
import { formatPlainWeight, RankingEngine } from './RankingEngine';
import { BENCH_NAMES, DEADLIFT_NAMES, SQUAT_NAMES } from './storage';

export type RecoveryStatus = 'fresh' | 'recovering' | 'fatigued';

export interface MuscleRecoveryState {
  muscle: MuscleGroup;
  recoveryPercent: number;
  status: RecoveryStatus;
  hoursSinceLastWorked: number | null;
  setsLast7Days: number;
  lastExerciseName: string | null;
}

export type AdviceCategory = 'recovery' | 'performance' | 'balance';
export type AdviceTone = 'positive' | 'caution' | 'action';

export interface TrainingAdviceItem {
  id: string;
  category: AdviceCategory;
  tone: AdviceTone;
  meta: string;
  title: string;
  summary: string;
  action?: {
    label: string;
    exerciseId?: string;
    liftGoal?: 'bench' | 'squat' | 'deadlift';
    openSplits?: boolean;
  };
}

export interface TrainingAdviceReport {
  hasData: boolean;
  overallReadinessPercent: number;
  muscleRecovery: MuscleRecoveryState[];
  advices: TrainingAdviceItem[];
}

const RECOVERY_WINDOW_HOURS: Record<MuscleGroup, number> = {
  [MuscleGroup.QUADS]: 72,
  [MuscleGroup.HAMSTRINGS]: 72,
  [MuscleGroup.GLUTES]: 72,
  [MuscleGroup.LOWER_BACK]: 72,
  [MuscleGroup.CHEST]: 60,
  [MuscleGroup.LATS]: 60,
  [MuscleGroup.TRAPS]: 60,
  [MuscleGroup.SHOULDERS]: 48,
  [MuscleGroup.BICEPS]: 48,
  [MuscleGroup.TRICEPS]: 48,
  [MuscleGroup.FOREARMS]: 48,
  [MuscleGroup.CORE]: 48,
  [MuscleGroup.CALVES]: 48,
};

const RECOMMENDED_EXERCISE_BY_MUSCLE: Record<MuscleGroup, string> = {
  [MuscleGroup.CHEST]: 'ex_bench',
  [MuscleGroup.SHOULDERS]: 'ex_ohp',
  [MuscleGroup.BICEPS]: 'ex_ez_bar_curl',
  [MuscleGroup.TRICEPS]: 'ex_close_grip',
  [MuscleGroup.FOREARMS]: 'ex_farmers_walk',
  [MuscleGroup.CORE]: 'ex_hanging_leg_raise',
  [MuscleGroup.TRAPS]: 'ex_barbell_shrug',
  [MuscleGroup.LATS]: 'ex_barbell_row',
  [MuscleGroup.LOWER_BACK]: 'ex_deadlift',
  [MuscleGroup.GLUTES]: 'ex_hip_thrust',
  [MuscleGroup.QUADS]: 'ex_squat',
  [MuscleGroup.HAMSTRINGS]: 'ex_romanian_deadlift',
  [MuscleGroup.CALVES]: 'ex_standing_calf',
};

const COMPOUND_PRIORITY: MuscleGroup[] = [
  MuscleGroup.CHEST,
  MuscleGroup.LATS,
  MuscleGroup.QUADS,
  MuscleGroup.HAMSTRINGS,
  MuscleGroup.SHOULDERS,
  MuscleGroup.LOWER_BACK,
  MuscleGroup.GLUTES,
  MuscleGroup.TRICEPS,
  MuscleGroup.BICEPS,
  MuscleGroup.TRAPS,
  MuscleGroup.CORE,
  MuscleGroup.CALVES,
  MuscleGroup.FOREARMS,
];

function formatDurationAgo(hours: number, isArabic: boolean): string {
  if (hours < 1) {
    return isArabic ? 'منذ أقل من ساعة' : '<1h ago';
  }
  const roundedHours = Math.round(hours);
  if (roundedHours < 48) {
    return isArabic ? `منذ ${roundedHours} س` : `${roundedHours}h ago`;
  }
  const days = Math.round(roundedHours / 24);
  return isArabic ? `منذ ${days} ي` : `${days}d ago`;
}

function getMuscleLabel(muscle: MuscleGroup, isArabic: boolean): string {
  return isArabic ? muscleNameArabic(muscle) : MUSCLE_DISPLAY_NAMES[muscle];
}

function getExerciseLabel(exerciseId: string, isArabic: boolean): string {
  const item = ExerciseLibrary.getById(exerciseId);
  if (!item) return exerciseId;
  if (isArabic) {
    return arabicExercises[exerciseId]?.[0] ?? item.name;
  }
  return item.name;
}

function formatSleepDuration(minutes: number, isArabic: boolean): string {
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (isArabic) {
    return mins > 0 ? `${hrs} س ${mins} د` : `${hrs} س`;
  }
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function daysBetweenDateKey(dateKey: string, nowMs: number): number {
  const parsed = Date.parse(`${dateKey}T12:00:00`);
  if (!Number.isFinite(parsed)) return 999;
  return Math.max(0, Math.round((nowMs - parsed) / (24 * 3600 * 1000)));
}

export function buildTrainingAdviceReport(
  workouts: WorkoutWithSets[],
  muscleRanks: Record<MuscleGroup, MuscleRankInfo>,
  weightUnit: WeightUnit,
  isArabic: boolean,
  nowMs: number,
  healthMetrics: DailyHealthMetric[] = [],
): TrainingAdviceReport {
  const sorted = [...workouts].sort((a, b) => b.workoutLog.timestamp - a.workoutLog.timestamp);
  const completedWorkouts = sorted.filter((w) => w.sets.some((s) => s.isCompleted));
  const sortedMetrics = [...healthMetrics].sort((a, b) => b.date.localeCompare(a.date));

  const hourMs = 3600 * 1000;
  const sevenDaysMs = 7 * 24 * hourMs;
  const fourteenDaysMs = 14 * 24 * hourMs;

  const fatigueAccum: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const lastWorkedMs: Record<MuscleGroup, number | null> = {} as Record<MuscleGroup, number | null>;
  const sets7d: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const sets14d: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const lastExName: Record<MuscleGroup, string | null> = {} as Record<MuscleGroup, string | null>;

  for (const m of ALL_MUSCLE_GROUPS) {
    fatigueAccum[m] = 0;
    lastWorkedMs[m] = null;
    sets7d[m] = 0;
    sets14d[m] = 0;
    lastExName[m] = null;
  }

  let setsThisWeek = 0;
  let setsPrevWeek = 0;

  for (const w of completedWorkouts) {
    const ageMs = Math.max(0, nowMs - w.workoutLog.timestamp);
    const hoursAgo = ageMs / hourMs;
    const isLast7d = ageMs <= sevenDaysMs;
    const isLast14d = ageMs <= fourteenDaysMs;

    const sessionEffectiveSets: Partial<Record<MuscleGroup, number>> = {};

    for (const s of w.sets) {
      if (!s.isCompleted) continue;

      if (isLast7d) setsThisWeek += 1;
      else if (isLast14d) setsPrevWeek += 1;

      const item = ExerciseLibrary.findByName(s.exerciseName);
      if (!item) continue;

      const intensityMult =
        typeof s.rpe === 'number' && s.rpe >= 9
          ? 1.25
          : (typeof s.rpe === 'number' && s.rpe >= 8) || (!item.isTimed && s.actualReps > 0 && s.actualReps <= 4)
            ? 1.1
            : 1.0;

      const creditMuscle = (muscle: MuscleGroup, factor: number) => {
        const eff = factor * intensityMult;
        sessionEffectiveSets[muscle] = (sessionEffectiveSets[muscle] ?? 0) + eff;

        if (isLast7d) sets7d[muscle] += factor;
        if (isLast14d) sets14d[muscle] += factor;

        const prevTs = lastWorkedMs[muscle];
        if (prevTs === null || w.workoutLog.timestamp > prevTs) {
          lastWorkedMs[muscle] = w.workoutLog.timestamp;
          lastExName[muscle] = item.name;
        }
      };

      creditMuscle(item.muscleGroup, 1.0);
      for (const sec of item.secondaryMuscles) {
        creditMuscle(sec, 0.5);
      }
    }

    if (isLast7d) {
      for (const m of ALL_MUSCLE_GROUPS) {
        const effSets = sessionEffectiveSets[m] ?? 0;
        if (effSets <= 0) continue;
        const windowHours = RECOVERY_WINDOW_HOURS[m];
        const remainingRatio = Math.max(0, 1 - hoursAgo / windowHours);
        if (remainingRatio <= 0) continue;
        const sessionImpact = Math.min(1.0, 0.25 + effSets * 0.12);
        fatigueAccum[m] += sessionImpact * remainingRatio;
      }
    }
  }

  const muscleRecovery: MuscleRecoveryState[] = ALL_MUSCLE_GROUPS.map((muscle) => {
    const cappedFatigue = Math.min(1, fatigueAccum[muscle]);
    const recoveryPercent = Math.round((1 - cappedFatigue) * 100);
    const status: RecoveryStatus =
      recoveryPercent >= 85 ? 'fresh' : recoveryPercent >= 55 ? 'recovering' : 'fatigued';
    const lastTs = lastWorkedMs[muscle];
    return {
      muscle,
      recoveryPercent,
      status,
      hoursSinceLastWorked: lastTs !== null ? Math.max(0, (nowMs - lastTs) / hourMs) : null,
      setsLast7Days: Math.round(sets7d[muscle] * 10) / 10,
      lastExerciseName: lastExName[muscle],
    };
  });

  // Evaluate recent Mi Fitness systemic biometrics (sleep, resting HR, steps, cardio workouts)
  const recentMetrics = sortedMetrics.filter((m) => daysBetweenDateKey(m.date, nowMs) <= 2);
  const latestSleepMetric = recentMetrics.find((m) => typeof m.sleepMinutes === 'number' && m.sleepMinutes > 0);
  const latestRhrMetric = recentMetrics.find(
    (m) => typeof m.restingHeartRate === 'number' && m.restingHeartRate > 0,
  );
  const rhrBaselinePool = sortedMetrics
    .filter((m) => daysBetweenDateKey(m.date, nowMs) <= 21 && typeof m.restingHeartRate === 'number')
    .map((m) => m.restingHeartRate as number);
  const baselineRhr =
    rhrBaselinePool.length >= 3
      ? Math.round((rhrBaselinePool.reduce((s, v) => s + v, 0) / rhrBaselinePool.length) * 10) / 10
      : null;
  const latestStepsMetric = recentMetrics.find((m) => typeof m.steps === 'number' && m.steps > 0);

  const recentCardioSessions = sorted.filter(
    (w) =>
      w.workoutLog.cardioMetrics &&
      nowMs - w.workoutLog.timestamp <= 36 * 3600 * 1000 &&
      w.workoutLog.totalDurationSeconds >= 1200,
  );

  let biometricDelta = 0;
  if (latestSleepMetric?.sleepMinutes) {
    if (latestSleepMetric.sleepMinutes < 360) biometricDelta -= 15;
    else if (latestSleepMetric.sleepMinutes < 420) biometricDelta -= 7;
    else if (latestSleepMetric.sleepMinutes >= 450) biometricDelta += 4;
  }
  const rhrDelta =
    latestRhrMetric?.restingHeartRate && baselineRhr !== null
      ? Math.round((latestRhrMetric.restingHeartRate - baselineRhr) * 10) / 10
      : null;
  if (rhrDelta !== null) {
    if (rhrDelta >= 5) biometricDelta -= 12;
    else if (rhrDelta >= 3) biometricDelta -= 6;
  }
  if ((latestStepsMetric?.steps ?? 0) >= 15000 || recentCardioSessions.length > 0) {
    biometricDelta -= 4;
  }

  if (completedWorkouts.length === 0 && recentMetrics.length === 0 && recentCardioSessions.length === 0) {
    return {
      hasData: false,
      overallReadinessPercent: 100,
      muscleRecovery,
      advices: [],
    };
  }

  const workedMuscles = muscleRecovery.filter((m) => m.hoursSinceLastWorked !== null);
  const muscularReadiness =
    workedMuscles.length > 0
      ? Math.round(workedMuscles.reduce((sum, m) => sum + m.recoveryPercent, 0) / workedMuscles.length)
      : 100;
  const overallReadinessPercent = Math.max(15, Math.min(100, muscularReadiness + biometricDelta));

  const advices: TrainingAdviceItem[] = [];

  // 0. Systemic Biometric Advice (Mi Fitness Sleep, Resting HR, & Cardio Load)
  if (latestSleepMetric?.sleepMinutes) {
    const mins = latestSleepMetric.sleepMinutes;
    const sleepFormatted = formatSleepDuration(mins, isArabic);
    if (mins < 390) {
      advices.push({
        id: 'mi_low_sleep',
        category: 'recovery',
        tone: 'caution',
        meta: isArabic ? `النوم (Mi Fitness) · ${sleepFormatted}` : `Sleep (Mi Fitness) · ${sleepFormatted}`,
        title: isArabic
          ? `نوم قصير الليلة الماضية (${sleepFormatted})`
          : `Short sleep detected (${sleepFormatted})`,
        summary: isArabic
          ? `سجّل Mi Fitness نوماً أقل من 6.5 ساعات. خفّض أوزان القمة بنسبة 5–10% اليوم أو ركّز على مجموعات تقنية بدل محاولات 1RM القصوى.`
          : `Mi Fitness recorded under 6.5 hours of sleep. Trim top-set intensity by 5–10% today or prioritize crisp technique work over maximal 1RM attempts.`,
      });
    } else if (mins >= 450 && (rhrDelta === null || rhrDelta < 3)) {
      const deepPart =
        typeof latestSleepMetric.deepSleepMinutes === 'number' && latestSleepMetric.deepSleepMinutes > 0
          ? isArabic
            ? ` (نوم عميق ${formatSleepDuration(latestSleepMetric.deepSleepMinutes, true)})`
            : ` (${formatSleepDuration(latestSleepMetric.deepSleepMinutes, false)} deep sleep)`
          : '';
      advices.push({
        id: 'mi_optimal_sleep',
        category: 'recovery',
        tone: 'positive',
        meta: isArabic ? `النوم (Mi Fitness) · ${sleepFormatted}` : `Sleep (Mi Fitness) · ${sleepFormatted}`,
        title: isArabic
          ? `استشفاء عصبي ممتاز (${sleepFormatted})`
          : `Strong overnight sleep (${sleepFormatted})`,
        summary: isArabic
          ? `حصلت على ${sleepFormatted} من النوم${deepPart} مع ثبات معدل النبض أثناء الراحة. نافذة مثالية للأوزان الثقيلة أو كسر رقم قياسي.`
          : `You logged ${sleepFormatted} of sleep${deepPart} with steady resting heart rate. Ideal systemic readiness for heavy compound top sets.`,
      });
    }
  }

  if (rhrDelta !== null && latestRhrMetric?.restingHeartRate && rhrDelta >= 4 && baselineRhr !== null) {
    advices.push({
      id: 'mi_rhr_elevated',
      category: 'recovery',
      tone: 'caution',
      meta: isArabic
        ? `نبض الراحة · ${latestRhrMetric.restingHeartRate} نبضة/د (المعدل ${baselineRhr})`
        : `Resting HR · ${latestRhrMetric.restingHeartRate} bpm (baseline ${baselineRhr})`,
      title: isArabic
        ? `ارتفاع نبض الراحة (+${rhrDelta} نبضة/د عن المعتاد)`
        : `Elevated resting heart rate (+${rhrDelta} bpm above baseline)`,
      summary: isArabic
        ? `معدل النبض أثناء الراحة أعلى من متوسط آخر 3 أسابيع. يشير ذلك إلى إجهاد جهازي متراكم—حافظ على جهد RPE 7–8 أو خذ يوماً للاستشفاء النشط.`
        : `Your resting heart rate is elevated above your 3-week baseline, signaling systemic strain. Keep lifting around RPE 7–8 or schedule active recovery.`,
    });
  }

  if (recentCardioSessions.length > 0 || (latestStepsMetric?.steps ?? 0) >= 14000) {
    const cardioSession = recentCardioSessions[0];
    const cardioMin = cardioSession ? Math.round(cardioSession.workoutLog.totalDurationSeconds / 60) : 0;
    const sportName = cardioSession?.workoutLog.cardioMetrics?.sportType ?? 'Cardio';
    const stepsCount = latestStepsMetric?.steps ?? 0;

    advices.push({
      id: 'mi_cardio_interference',
      category: 'balance',
      tone: 'action',
      meta: isArabic
        ? cardioSession
          ? `كارديو (Mi Fitness) · ${cardioMin} د`
          : `النشاط اليومي · ${stepsCount.toLocaleString()} خطوة`
        : cardioSession
          ? `Cardio (Mi Fitness) · ${cardioMin}m ${sportName}`
          : `Daily activity · ${stepsCount.toLocaleString()} steps`,
      title: isArabic
        ? `حمل عالٍ على الجزء السفلي من النشاط الهوائي`
        : `Factor recent cardio load into leg recovery`,
      summary: isArabic
        ? cardioSession
          ? `أكملت جلسة ${sportName} لمدة ${cardioMin} دقيقة مؤخراً. امنح عضلات الساقين هامش راحة إضافي قبل السكوات أو الديدلفت الثقيل، أو ركّز اليوم على الجزء العلوي.`
          : `سجلت ${stepsCount.toLocaleString()} خطوة مؤخراً. خذ إحماءً إضافياً للورك والكاحل إذا كان لديك تمرين سكوات اليوم.`
        : cardioSession
          ? `You logged a ${cardioMin}m ${sportName} session recently. Avoid pairing maximal Squat or Deadlift PR attempts right after heavy lower-body cardio.`
          : `High step volume (${stepsCount.toLocaleString()} steps) adds mild lower-body fatigue. Add extra hip warm-up sets before heavy Squat or Deadlift work.`,
    });
  }

  if (completedWorkouts.length === 0) {
    return {
      hasData: true,
      overallReadinessPercent,
      muscleRecovery,
      advices,
    };
  }

  // 1. Recovery & Readiness Advice (what to train vs rest today)
  const fatiguedMuscles = muscleRecovery
    .filter((m) => m.status === 'fatigued')
    .sort((a, b) => a.recoveryPercent - b.recoveryPercent);
  const recoveringMuscles = muscleRecovery
    .filter((m) => m.status === 'recovering')
    .sort((a, b) => a.recoveryPercent - b.recoveryPercent);
  const freshTrainedPriority = COMPOUND_PRIORITY.map((m) => muscleRecovery.find((r) => r.muscle === m)!).filter(
    (r) => r.status === 'fresh',
  );

  const recommendedTarget =
    freshTrainedPriority
      .slice()
      .sort((a, b) => {
        const aHrs = a.hoursSinceLastWorked ?? 999;
        const bHrs = b.hoursSinceLastWorked ?? 999;
        return bHrs - aHrs;
      })[0] ?? muscleRecovery[0];

  const latestWorkoutHours = Math.max(0, (nowMs - completedWorkouts[0].workoutLog.timestamp) / hourMs);

  if (fatiguedMuscles.length > 0) {
    const tiredNames = fatiguedMuscles
      .slice(0, 2)
      .map((m) => getMuscleLabel(m.muscle, isArabic))
      .join(isArabic ? ' و' : ' & ');
    const topTired = fatiguedMuscles[0];
    const targetName = getMuscleLabel(recommendedTarget.muscle, isArabic);
    const exId = RECOMMENDED_EXERCISE_BY_MUSCLE[recommendedTarget.muscle];
    const exLabel = getExerciseLabel(exId, isArabic);

    advices.push({
      id: 'recovery_focus',
      category: 'recovery',
      tone: 'action',
      meta: isArabic
        ? `الاستشفاء · ${formatDurationAgo(topTired.hoursSinceLastWorked ?? 0, true)}`
        : `Recovery · ${formatDurationAgo(topTired.hoursSinceLastWorked ?? 0, false)}`,
      title: isArabic
        ? `أرح ${tiredNames} · استهدف ${targetName} اليوم`
        : `Rest ${tiredNames} · Train ${targetName} today`,
      summary: isArabic
        ? `عضلة ${getMuscleLabel(topTired.muscle, true)} في مرحلة الاستشفاء (${topTired.recoveryPercent}% جاهزية بعد ${topTired.setsLast7Days} مجموعات هذا الأسبوع). في المقابل، عضلة ${targetName} جاهزة بنسبة ${recommendedTarget.recoveryPercent}% لتحمل تمرين ثقيل.`
        : `${getMuscleLabel(topTired.muscle, false)} is at ${topTired.recoveryPercent}% recovery after ${topTired.setsLast7Days} sets this week. ${targetName} is ${recommendedTarget.recoveryPercent}% recovered and ready for productive work.`,
      action: {
        label: isArabic ? `ابدأ ${exLabel}` : `Start ${exLabel}`,
        exerciseId: exId,
      },
    });
  } else if (recoveringMuscles.length > 0 && latestWorkoutHours < 36) {
    const recItem = recoveringMuscles[0];
    const targetName = getMuscleLabel(recommendedTarget.muscle, isArabic);
    const exId = RECOMMENDED_EXERCISE_BY_MUSCLE[recommendedTarget.muscle];
    const exLabel = getExerciseLabel(exId, isArabic);

    advices.push({
      id: 'recovery_split_pivot',
      category: 'recovery',
      tone: 'positive',
      meta: isArabic
        ? `الاستشفاء · ${formatDurationAgo(latestWorkoutHours, true)}`
        : `Recovery · ${formatDurationAgo(latestWorkoutHours, false)}`,
      title: isArabic
        ? `${targetName} جاهزة تماماً للجلسة القادمة`
        : `${targetName} is primed for your next session`,
      summary: isArabic
        ? `${getMuscleLabel(recItem.muscle, true)} لا تزال تستكمل استشفاءها (${recItem.recoveryPercent}%). التبديل إلى ${targetName} (${recommendedTarget.recoveryPercent}% جاهزية) يحافظ على وتيرة التقدم دون إجهاد زائد.`
        : `${getMuscleLabel(recItem.muscle, false)} is still rebounding (${recItem.recoveryPercent}%). Shifting focus to ${targetName} (${recommendedTarget.recoveryPercent}% recovered) keeps momentum high without accumulating fatigue.`,
      action: {
        label: isArabic ? `ابدأ ${exLabel}` : `Start ${exLabel}`,
        exerciseId: exId,
      },
    });
  } else {
    const targetName = getMuscleLabel(recommendedTarget.muscle, isArabic);
    const exId = RECOMMENDED_EXERCISE_BY_MUSCLE[recommendedTarget.muscle];
    const exLabel = getExerciseLabel(exId, isArabic);

    advices.push({
      id: 'recovery_all_fresh',
      category: 'recovery',
      tone: 'positive',
      meta: isArabic
        ? `الاستشفاء · ${formatDurationAgo(latestWorkoutHours, true)}`
        : `Recovery · ${formatDurationAgo(latestWorkoutHours, false)}`,
      title: isArabic
        ? `الجسم مستشفٍ بالكامل (${overallReadinessPercent}% جاهزية)`
        : `Fully recovered (${overallReadinessPercent}% readiness)`,
      summary: isArabic
        ? `مضى ${formatDurationAgo(latestWorkoutHours, true)} منذ آخر جلسة، وكل المجموعات العضلية فوق 85% استشفاء. وقت مثالي لتجربة رقم قياسي أو رفع أوزان ${targetName}.`
        : `It has been ${formatDurationAgo(latestWorkoutHours, false)} since your last session and all muscles are 85%+ recovered. Ideal window to push heavy top sets or focus on ${targetName}.`,
      action: {
        label: isArabic ? `ابدأ ${exLabel}` : `Start ${exLabel}`,
        exerciseId: exId,
      },
    });
  }

  // 2. RPE / Acute Fatigue & Weekly Volume Spike Check
  const latestWorkout = completedWorkouts[0];
  const latestRpes = latestWorkout.sets
    .filter((s) => s.isCompleted && typeof s.rpe === 'number')
    .map((s) => s.rpe as number);
  const avgLatestRpe =
    latestRpes.length >= 2 ? latestRpes.reduce((sum, v) => sum + v, 0) / latestRpes.length : null;

  if (avgLatestRpe !== null && avgLatestRpe >= 8.8) {
    const roundedRpe = Math.round(avgLatestRpe * 10) / 10;
    advices.push({
      id: 'fatigue_high_rpe',
      category: 'recovery',
      tone: 'caution',
      meta: isArabic ? `الجهد · متوسط RPE ${roundedRpe}` : `Effort · Avg RPE ${roundedRpe}`,
      title: isArabic
        ? `حمل عالٍ في الجلسة الأخيرة (RPE ${roundedRpe})`
        : `High intensity strain in last session (RPE ${roundedRpe})`,
      summary: isArabic
        ? `بلغ متوسط الجهد المدرك ${roundedRpe} عبر ${latestRpes.length} مجموعات في آخر تمرين. يُنصح اليوم بالبقاء عند RPE 7–8 أو التركيز على الأداء التقني لتجنب الإجهاد العصبي.`
        : `Your latest session averaged RPE ${roundedRpe} across ${latestRpes.length} logged sets. Keep working sets around RPE 7–8 today or prioritize crisp technique to manage nervous-system fatigue.`,
    });
  } else if (setsPrevWeek >= 8 && setsThisWeek > setsPrevWeek * 1.4) {
    const pctJump = Math.round(((setsThisWeek - setsPrevWeek) / setsPrevWeek) * 100);
    advices.push({
      id: 'fatigue_volume_spike',
      category: 'recovery',
      tone: 'caution',
      meta: isArabic
        ? `الحجم الأسبوعي · +${pctJump}%`
        : `Weekly volume · +${pctJump}%`,
      title: isArabic
        ? `قفزة سريعة في حجم التمرين (+${pctJump}%)`
        : `Sharp weekly volume jump (+${pctJump}%)`,
      summary: isArabic
        ? `أنجزت ${setsThisWeek} مجموعة هذا الأسبوع مقارنةً بـ ${setsPrevWeek} في الأسبوع الماضي. حافظ على ثبات المجموعات في الأيام القادمة ليستوعب الجسم هذا الحمل بأمان.`
        : `You logged ${setsThisWeek} completed sets in the last 7 days versus ${setsPrevWeek} the prior week. Hold volume steady over the next few days so joints and connective tissue adapt cleanly.`,
    });
  }

  // 3. Past Sessions Performance & Progression Analysis (Main Lifts)
  const mainLiftDefs: Array<{
    key: 'bench' | 'squat' | 'deadlift';
    enName: string;
    arName: string;
    names: Set<string>;
  }> = [
    { key: 'bench', enName: 'Bench Press', arName: 'بنش برس', names: BENCH_NAMES },
    { key: 'squat', enName: 'Barbell Squat', arName: 'سكوات بالبار', names: SQUAT_NAMES },
    { key: 'deadlift', enName: 'Deadlift', arName: 'ديدلفت', names: DEADLIFT_NAMES },
  ];

  const unitLabel = isArabic ? (weightUnit === 'kg' ? 'كجم' : 'رطل') : weightUnit;
  const minProgressDelta = weightUnit === 'lbs' ? 3 : 1.5;

  let addedPerformanceCard = false;
  for (const lift of mainLiftDefs) {
    if (addedPerformanceCard) break;

    const sessionPeaks: number[] = [];
    for (const w of completedWorkouts) {
      let bestSessionEst = 0;
      for (const s of w.sets) {
        if (!s.isCompleted || s.actualWeight <= 0 || s.actualReps <= 0 || !lift.names.has(s.exerciseName)) {
          continue;
        }
        const kg = RankingEngine.toKg(s.actualWeight, w.workoutLog.unit);
        const estDisplay = RankingEngine.fromKg(RankingEngine.estimateOneRepMax(kg, s.actualReps), weightUnit);
        if (estDisplay > bestSessionEst) bestSessionEst = estDisplay;
      }
      if (bestSessionEst > 0) {
        sessionPeaks.push(Math.round(bestSessionEst * 10) / 10);
      }
      if (sessionPeaks.length >= 4) break;
    }

    if (sessionPeaks.length >= 2) {
      const latestPeak = sessionPeaks[0];
      const priorBest = Math.max(...sessionPeaks.slice(1));
      const delta = Math.round((latestPeak - priorBest) * 10) / 10;
      const liftLabel = isArabic ? lift.arName : lift.enName;

      if (delta >= minProgressDelta) {
        advices.push({
          id: `perf_up_${lift.key}`,
          category: 'performance',
          tone: 'positive',
          meta: isArabic
            ? `الأداء · آخر ${sessionPeaks.length} جلسات`
            : `Performance · Last ${sessionPeaks.length} sessions`,
          title: isArabic
            ? `تقدم قوي في ${liftLabel} (+${formatPlainWeight(delta)} ${unitLabel})`
            : `${liftLabel} trending up (+${formatPlainWeight(delta)} ${unitLabel})`,
          summary: isArabic
            ? `ارتفع 1RM التقديري إلى ${formatPlainWeight(latestPeak)} ${unitLabel} مقارنة بـ ${formatPlainWeight(priorBest)} ${unitLabel} سابقاً. واصل الزيادة التدريجية بإضافة +${weightUnit === 'lbs' ? '5' : '2.5'} ${unitLabel} أو تكرار إضافي في الجلسة القادمة.`
            : `Estimated 1RM reached ${formatPlainWeight(latestPeak)} ${unitLabel} (up from ${formatPlainWeight(priorBest)} ${unitLabel}). Keep progressive overload steady with +${weightUnit === 'lbs' ? '5' : '2.5'} ${unitLabel} or +1 rep next session.`,
          action: {
            label: isArabic ? `جلسة ${liftLabel}` : `${liftLabel} Session`,
            liftGoal: lift.key,
          },
        });
        addedPerformanceCard = true;
      } else if (sessionPeaks.length >= 3 && Math.max(...sessionPeaks.slice(0, 3)) - Math.min(...sessionPeaks.slice(0, 3)) <= minProgressDelta) {
        advices.push({
          id: `perf_plateau_${lift.key}`,
          category: 'performance',
          tone: 'caution',
          meta: isArabic
            ? `الأداء · ثبات خلال 3 جلسات`
            : `Performance · 3-session plateau`,
          title: isArabic
            ? `ثبات في ${liftLabel} عند ~${formatPlainWeight(latestPeak)} ${unitLabel}`
            : `${liftLabel} plateaued near ${formatPlainWeight(latestPeak)} ${unitLabel}`,
          summary: isArabic
            ? `استقر 1RM التقديري في آخر 3 جلسات حول ${formatPlainWeight(latestPeak)} ${unitLabel}. جرّب خفض الوزن 5–10% وزيادة التكرارات أو إدخال تمرين مساعد لتجاوز نقطة التوقف.`
            : `Your last 3 sessions held steady around ${formatPlainWeight(latestPeak)} ${unitLabel} est. 1RM. Try a 5–10% back-off volume wave or a variation lift to spark new progression.`,
          action: {
            label: isArabic ? `جلسة ${liftLabel}` : `${liftLabel} Session`,
            liftGoal: lift.key,
          },
        });
        addedPerformanceCard = true;
      }
    }
  }

  // Fallback performance insight from most recent workout volume/PR if no multi-session trend matched
  if (!addedPerformanceCard) {
    let latestVol = 0;
    let bestSetEst = 0;
    let bestEx = '';
    for (const s of latestWorkout.sets) {
      if (!s.isCompleted || s.actualWeight <= 0 || s.actualReps <= 0) continue;
      const kg = RankingEngine.toKg(s.actualWeight, latestWorkout.workoutLog.unit);
      const wDisp = RankingEngine.fromKg(kg, weightUnit);
      latestVol += wDisp * s.actualReps;
      const est = RankingEngine.estimateOneRepMax(wDisp, s.actualReps);
      if (est > bestSetEst) {
        bestSetEst = est;
        bestEx = s.exerciseName;
      }
    }
    if (latestVol > 0 && bestEx) {
      const roundedVol = Math.round(latestVol);
      const roundedEst = Math.round(bestSetEst * 2) / 2;
      const item = ExerciseLibrary.findByName(bestEx);
      const exLabel = item ? getExerciseLabel(item.id, isArabic) : bestEx;

      advices.push({
        id: 'perf_recent_summary',
        category: 'performance',
        tone: 'positive',
        meta: isArabic
          ? `آخر جلسة · ${formatDurationAgo(latestWorkoutHours, true)}`
          : `Last session · ${formatDurationAgo(latestWorkoutHours, false)}`,
        title: isArabic
          ? `أداء الجلسة الأخيرة: ${formatPlainWeight(roundedVol)} ${unitLabel} حجم`
          : `Last session output: ${formatPlainWeight(roundedVol)} ${unitLabel} volume`,
        summary: isArabic
          ? `أقوى أداء كان في ${exLabel} بمعدل 1RM تقديري ${formatPlainWeight(roundedEst)} ${unitLabel}. استمر في تسجيل جلسات متتالية لفتح تحليل التقدم طويل المدى.`
          : `Top lift in your latest workout was ${exLabel} at ${formatPlainWeight(roundedEst)} ${unitLabel} est. 1RM. Log another session for this lift to unlock multi-session trend coaching.`,
        action: item
          ? {
              label: isArabic ? `ابدأ ${exLabel}` : `Start ${exLabel}`,
              exerciseId: item.id,
            }
          : undefined,
      });
    }
  }

  // 4. Muscle Balance / Lagging Muscle Group Check (Last 14 days + Ranks)
  if (completedWorkouts.length >= 2) {
    const structuralPriority: MuscleGroup[] = [
      MuscleGroup.LATS,
      MuscleGroup.HAMSTRINGS,
      MuscleGroup.SHOULDERS,
      MuscleGroup.CHEST,
      MuscleGroup.QUADS,
      MuscleGroup.GLUTES,
      MuscleGroup.LOWER_BACK,
      MuscleGroup.CORE,
    ];

    const mostWorked = ALL_MUSCLE_GROUPS.slice().sort((a, b) => sets14d[b] - sets14d[a])[0];
    const neglected = structuralPriority.find(
      (m) => sets14d[m] < 2 && sets14d[mostWorked] >= 4 && muscleRanks[m].score < muscleRanks[mostWorked].score,
    );

    if (neglected) {
      const negName = getMuscleLabel(neglected, isArabic);
      const topName = getMuscleLabel(mostWorked, isArabic);
      const exId = RECOMMENDED_EXERCISE_BY_MUSCLE[neglected];
      const exLabel = getExerciseLabel(exId, isArabic);

      advices.push({
        id: `balance_${neglected}`,
        category: 'balance',
        tone: 'action',
        meta: isArabic ? 'توازن العضلات · آخر 14 يوماً' : 'Muscle balance · Last 14 days',
        title: isArabic
          ? `أضف حجماً تدريبياً لعضلة ${negName}`
          : `Volume gap detected for ${negName}`,
        summary: isArabic
          ? `سجلت ${Math.round(sets14d[mostWorked] * 10) / 10} مجموعات لـ ${topName} خلال آخر أسبوعين مقابل ${Math.round(sets14d[neglected] * 10) / 10} فقط لـ ${negName}. إضافة ${exLabel} يحسّن التوازن العضلي والوقاية من الإصابات.`
          : `${topName} logged ${Math.round(sets14d[mostWorked] * 10) / 10} effective sets in the last 14 days vs ${Math.round(sets14d[neglected] * 10) / 10} for ${negName}. Adding ${exLabel} keeps strength balanced and joints healthy.`,
        action: {
          label: isArabic ? `ابدأ ${exLabel}` : `Start ${exLabel}`,
          exerciseId: exId,
        },
      });
    }
  }

  return {
    hasData: true,
    overallReadinessPercent,
    muscleRecovery,
    advices,
  };
}
