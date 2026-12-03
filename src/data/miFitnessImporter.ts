import JSZip from 'jszip';
import {
  DailyHealthMetric,
  ImportedCardioWorkout,
  MiFitnessSyncPayload,
} from '../types/models';

export interface MiFitnessImportReport {
  payload: MiFitnessSyncPayload;
  filesProcessed: string[];
  warnings: string[];
}

const SPORT_TYPE_MAP: Record<string, string> = {
  '1': 'Outdoor Running',
  '2': 'Walking',
  '3': 'Outdoor Cycling',
  '4': 'Indoor Cycling',
  '5': 'Swimming',
  '6': 'Treadmill Running',
  '7': 'Elliptical',
  '8': 'Rowing Machine',
  '9': 'Jump Rope',
  '10': 'HIIT',
  '11': 'Yoga',
  '12': 'Hiking',
  '13': 'Badminton',
  '14': 'Football',
  '15': 'Basketball',
  '16': 'Freestyle Training',
  outdoor_running: 'Outdoor Running',
  running: 'Running',
  run: 'Running',
  treadmill: 'Treadmill Running',
  indoor_running: 'Treadmill Running',
  walking: 'Walking',
  walk: 'Walking',
  outdoor_cycling: 'Outdoor Cycling',
  cycling: 'Cycling',
  indoor_cycling: 'Indoor Cycling',
  biking: 'Cycling',
  swimming: 'Swimming',
  pool_swimming: 'Pool Swimming',
  open_water_swimming: 'Open Water Swimming',
  hiking: 'Hiking',
  hiit: 'HIIT',
  elliptical: 'Elliptical',
  rowing: 'Rowing Machine',
  jump_rope: 'Jump Rope',
  rope_skipping: 'Jump Rope',
  yoga: 'Yoga',
  badminton: 'Badminton',
  football: 'Football',
  soccer: 'Football',
  basketball: 'Basketball',
  tennis: 'Tennis',
  stair_stepper: 'Stair Stepper',
  freestyle: 'Freestyle Training',
};

function formatSportName(raw: unknown): string {
  if (raw === null || raw === undefined) return 'Cardio Session';
  const str = String(raw).trim();
  if (!str) return 'Cardio Session';
  const normalized = str.toLowerCase().replace(/[\s-]+/g, '_');
  if (SPORT_TYPE_MAP[normalized]) return SPORT_TYPE_MAP[normalized];
  if (SPORT_TYPE_MAP[str]) return SPORT_TYPE_MAP[str];
  return str
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .slice(0, 64);
}

function toLocalDateKey(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseFlexibleTimestamp(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 1e12) return Math.round(raw);
    if (raw > 1e9) return Math.round(raw * 1000);
    return null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num > 1e12) return Math.round(num);
    if (num > 1e9) return Math.round(num * 1000);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }
  const normalized = trimmed.replace(/\//g, '-');
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const clean = val.trim().replace(',', '.');
    if (!clean) return null;
    const n = Number(clean);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeDurationSeconds(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  // Values over 24 hours in seconds that look like milliseconds (e.g., 1800000 ms)
  if (raw > 86400 && raw >= 60_000) return Math.round(raw / 1000);
  return Math.round(raw);
}

function normalizeSleepMinutes(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  // Sleep in seconds (> 1440 means it's expressed in seconds)
  if (raw > 1440) return Math.min(1440, Math.round(raw / 60));
  return Math.min(1440, Math.round(raw));
}

function parseCsvRows(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i++;
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim() !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function tryParseJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

interface DayAccumulator {
  date: string;
  aggregatedSteps?: number;
  intervalSteps: number;
  aggregatedCalories?: number;
  intervalCalories: number;
  sleepMinutes?: number;
  deepSleepMinutes?: number;
  remSleepMinutes?: number;
  lightSleepMinutes?: number;
  sleepScore?: number;
  restingHeartRate?: number;
  hrValues: number[];
  weightKg?: number;
  weightTimestamp?: number;
}

function getOrCreateDay(map: Map<string, DayAccumulator>, date: string): DayAccumulator {
  let acc = map.get(date);
  if (!acc) {
    acc = {
      date,
      intervalSteps: 0,
      intervalCalories: 0,
      hrValues: [],
    };
    map.set(date, acc);
  }
  return acc;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    if (k in obj) {
      const n = toFiniteNumber(obj[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return null;
}

function ingestCsvText(
  filename: string,
  csvText: string,
  dayMap: Map<string, DayAccumulator>,
  cardioList: ImportedCardioWorkout[],
  seenExternalIds: Set<string>,
): number {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return 0;

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const colIndex = (candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const lowerName = filename.toLowerCase();
  const isAggregatedFile = lowerName.includes('aggregated');

  // 1. Xiaomi hlth_center_sport_record / sport JSON-in-CSV or hlth_center_fitness_data format
  const keyIdx = colIndex(['key']);
  const valueIdx = colIndex(['value']);
  const timeIdx = colIndex(['time', 'update_time', 'uptime_data', 'starttime', 'start_time', 'date']);
  const categoryIdx = colIndex(['category']);

  let parsedRecords = 0;

  if (keyIdx >= 0 && valueIdx >= 0 && timeIdx >= 0) {
    const isSportFile = lowerName.includes('sport') || categoryIdx >= 0;

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const key = (row[keyIdx] ?? '').trim().toLowerCase();
      const rawVal = row[valueIdx] ?? '';
      const ts = parseFlexibleTimestamp(row[timeIdx]);
      if (!ts) continue;

      const json = tryParseJson(rawVal);
      if (!json) continue;

      if (
        isSportFile ||
        key.includes('sport') ||
        key.includes('workout') ||
        'sport_type' in json ||
        'duration' in json ||
        'sport_time' in json
      ) {
        const startTs =
          parseFlexibleTimestamp(json.start_time ?? json.startTime) ?? ts;
        const durationRaw = pickNumber(json, ['duration', 'sport_time', 'total_time', 'time_cost']) ?? 0;
        const durationSeconds = normalizeDurationSeconds(durationRaw);
        const sportRaw = pickString(json, ['sport_type', 'sportType', 'type', 'category']) ?? key;
        const sportType = formatSportName(sportRaw);

        // Avoid accidentally treating non-sport entries with tiny 0s duration as workouts
        if (durationSeconds >= 60 || 'sport_type' in json || isSportFile) {
          const caloriesBurned = pickNumber(json, ['calories', 'calorie', 'total_cal', 'energy']) ?? undefined;
          const distanceMeters = pickNumber(json, ['distance', 'total_dist']) ?? undefined;
          const avgHeartRate = pickNumber(json, ['avg_hr', 'avg_heart_rate', 'heart_rate_avg', 'avgHeartRate']) ?? undefined;
          const maxHeartRate = pickNumber(json, ['max_hr', 'max_heart_rate', 'heart_rate_max', 'maxHeartRate']) ?? undefined;
          const steps = pickNumber(json, ['steps', 'step']) ?? undefined;

          const extId = `mi_sport_${startTs}_${sportType.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 128);
          if (!seenExternalIds.has(extId)) {
            seenExternalIds.add(extId);
            cardioList.push({
              externalId: extId,
              title: sportType,
              sportType,
              timestamp: startTs,
              durationSeconds: Math.max(60, durationSeconds),
              ...(distanceMeters !== undefined && distanceMeters >= 0 ? { distanceMeters } : {}),
              ...(caloriesBurned !== undefined && caloriesBurned >= 0 ? { caloriesBurned } : {}),
              ...(avgHeartRate !== undefined && avgHeartRate >= 20 && avgHeartRate <= 250 ? { avgHeartRate } : {}),
              ...(maxHeartRate !== undefined && maxHeartRate >= 20 && maxHeartRate <= 260 ? { maxHeartRate } : {}),
              ...(steps !== undefined && steps >= 0 ? { steps } : {}),
              source: 'mi_fitness',
            });
            parsedRecords++;
          }
          continue;
        }
      }

      const dateKey = toLocalDateKey(ts);
      const day = getOrCreateDay(dayMap, dateKey);

      // Sleep records
      if (
        key.includes('sleep') ||
        'sleep_deep_duration' in json ||
        'sleep_light_duration' in json ||
        'bedtime' in json
      ) {
        const deepRaw = pickNumber(json, ['sleep_deep_duration', 'deep_sleep', 'deep', 'deepSleepTime']);
        const remRaw = pickNumber(json, ['sleep_rem_duration', 'rem_sleep', 'rem', 'remTime']);
        const lightRaw = pickNumber(json, ['sleep_light_duration', 'light_sleep', 'light', 'shallowSleepTime']);
        const totalRaw = pickNumber(json, ['duration', 'sleep_duration', 'total_duration', 'total_long']);
        const score = pickNumber(json, ['sleep_score', 'score']);

        const deep = deepRaw !== null ? normalizeSleepMinutes(deepRaw) : undefined;
        const rem = remRaw !== null ? normalizeSleepMinutes(remRaw) : undefined;
        const light = lightRaw !== null ? normalizeSleepMinutes(lightRaw) : undefined;
        const summed = (deep ?? 0) + (rem ?? 0) + (light ?? 0);
        const total =
          totalRaw !== null && totalRaw > 0
            ? normalizeSleepMinutes(totalRaw)
            : summed > 0
              ? summed
              : undefined;

        if (total !== undefined && total > 0) {
          day.sleepMinutes = Math.max(day.sleepMinutes ?? 0, total);
          if (deep !== undefined) day.deepSleepMinutes = deep;
          if (rem !== undefined) day.remSleepMinutes = rem;
          if (light !== undefined) day.lightSleepMinutes = light;
          if (score !== null && score >= 0 && score <= 100) day.sleepScore = Math.round(score);
          parsedRecords++;
        }
        continue;
      }

      // Weight records
      if (key.includes('weight') || key.includes('body') || 'weight' in json || 'weight_kg' in json) {
        const wKg = pickNumber(json, ['weight', 'weight_kg', 'weightKg']);
        if (wKg !== null && wKg >= 20 && wKg <= 400) {
          const rounded = Math.round(wKg * 10) / 10;
          if (!day.weightTimestamp || ts >= day.weightTimestamp) {
            day.weightKg = rounded;
            day.weightTimestamp = ts;
          }
          parsedRecords++;
        }
        continue;
      }

      // Heart rate records
      if (
        key.includes('heart_rate') ||
        key.includes('resting') ||
        key === 'hr' ||
        key === 'rhr' ||
        'bpm' in json ||
        'resting_hr' in json
      ) {
        const rhr = pickNumber(json, ['resting_hr', 'resting_heart_rate', 'rhr', 'restingHeartRate']);
        if (rhr !== null && rhr >= 25 && rhr <= 200) {
          day.restingHeartRate = Math.round(rhr);
          parsedRecords++;
        }
        const hr = pickNumber(json, ['bpm', 'hr', 'avg_hr', 'heart_rate', 'value']);
        if (hr !== null && hr >= 25 && hr <= 240) {
          if (key.includes('resting')) {
            day.restingHeartRate = Math.round(hr);
          } else {
            day.hrValues.push(hr);
          }
          parsedRecords++;
        }
        continue;
      }

      // Steps & Calories
      if (
        key.includes('step') ||
        key.includes('calorie') ||
        key.includes('activity') ||
        'steps' in json ||
        'calories' in json ||
        'active_calories' in json
      ) {
        const steps = pickNumber(json, ['steps', 'step', 'total_steps']);
        const cals = pickNumber(json, ['active_calories', 'calories', 'calorie', 'total_cal']);
        if (steps !== null && steps >= 0 && steps <= 300_000) {
          if (isAggregatedFile) {
            day.aggregatedSteps = Math.max(day.aggregatedSteps ?? 0, Math.round(steps));
          } else {
            day.intervalSteps += Math.round(steps);
          }
          parsedRecords++;
        }
        if (cals !== null && cals >= 0 && cals <= 30_000) {
          if (isAggregatedFile) {
            day.aggregatedCalories = Math.max(day.aggregatedCalories ?? 0, Math.round(cals));
          } else {
            day.intervalCalories += Math.round(cals);
          }
          parsedRecords++;
        }
      }
    }
    return parsedRecords;
  }

  // 2. Flat CSV export format (Zepp Life / Mi Fit / flat Mi Fitness summaries)
  const flatDateIdx = colIndex(['date', 'time', 'starttime', 'start_time', 'day']);
  if (flatDateIdx < 0) return 0;

  const stepsIdx = colIndex(['steps', 'step', 'totalsteps']);
  const calsIdx = colIndex(['calories', 'calorie', 'activecalories', 'active_calories', 'burn']);
  const weightIdx = colIndex(['weight', 'weight_kg', 'weight(kg)', 'bodyweight']);
  const deepIdx = colIndex(['deepsleeptime', 'deep_sleep', 'deep', 'deep_sleep_minutes']);
  const lightIdx = colIndex(['shallowsleeptime', 'light_sleep', 'light', 'light_sleep_minutes']);
  const remIdx = colIndex(['remtime', 'rem_sleep', 'rem', 'rem_minutes']);
  const sleepIdx = colIndex(['sleep', 'sleep_minutes', 'totalsleep', 'sleep_duration']);
  const sleepScoreIdx = colIndex(['sleepscore', 'sleep_score', 'score']);
  const rhrIdx = colIndex(['restingheartrate', 'resting_heart_rate', 'resting_hr', 'rhr']);
  const avgHrIdx = colIndex(['avgheartrate', 'avg_hr', 'heartrate', 'heart_rate', 'bpm']);
  const sportTypeIdx = colIndex(['type', 'sporttype', 'sport_type', 'activity', 'workout']);
  const sportDurationIdx = colIndex(['sporttime(s)', 'duration', 'duration(s)', 'sport_time']);
  const distanceIdx = colIndex(['distance(m)', 'distance', 'distance_m']);

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const ts = parseFlexibleTimestamp(row[flatDateIdx]);
    if (!ts) continue;

    // Sport row check
    if (sportTypeIdx >= 0 && sportDurationIdx >= 0) {
      const dur = toFiniteNumber(row[sportDurationIdx]);
      const rawType = (row[sportTypeIdx] ?? '').trim();
      if (rawType && dur !== null && dur > 0) {
        const durationSeconds = normalizeDurationSeconds(dur);
        const sportType = formatSportName(rawType);
        const dist = distanceIdx >= 0 ? toFiniteNumber(row[distanceIdx]) : null;
        const cals = calsIdx >= 0 ? toFiniteNumber(row[calsIdx]) : null;
        const hr = avgHrIdx >= 0 ? toFiniteNumber(row[avgHrIdx]) : null;
        const st = stepsIdx >= 0 ? toFiniteNumber(row[stepsIdx]) : null;
        const extId = `mi_flat_${ts}_${sportType.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 128);
        if (!seenExternalIds.has(extId)) {
          seenExternalIds.add(extId);
          cardioList.push({
            externalId: extId,
            title: sportType,
            sportType,
            timestamp: ts,
            durationSeconds: Math.max(60, durationSeconds),
            ...(dist !== null && dist >= 0 ? { distanceMeters: dist } : {}),
            ...(cals !== null && cals >= 0 ? { caloriesBurned: cals } : {}),
            ...(hr !== null && hr >= 20 && hr <= 250 ? { avgHeartRate: hr } : {}),
            ...(st !== null && st >= 0 ? { steps: st } : {}),
            source: 'mi_fitness',
          });
          parsedRecords++;
        }
        continue;
      }
    }

    const dateKey = toLocalDateKey(ts);
    const day = getOrCreateDay(dayMap, dateKey);

    if (stepsIdx >= 0) {
      const s = toFiniteNumber(row[stepsIdx]);
      if (s !== null && s >= 0 && s <= 300_000) {
        day.aggregatedSteps = Math.max(day.aggregatedSteps ?? 0, Math.round(s));
        parsedRecords++;
      }
    }
    if (calsIdx >= 0) {
      const c = toFiniteNumber(row[calsIdx]);
      if (c !== null && c >= 0 && c <= 30_000) {
        day.aggregatedCalories = Math.max(day.aggregatedCalories ?? 0, Math.round(c));
        parsedRecords++;
      }
    }
    if (weightIdx >= 0) {
      const w = toFiniteNumber(row[weightIdx]);
      if (w !== null && w >= 20 && w <= 400) {
        const rounded = Math.round(w * 10) / 10;
        if (!day.weightTimestamp || ts >= day.weightTimestamp) {
          day.weightKg = rounded;
          day.weightTimestamp = ts;
        }
        parsedRecords++;
      }
    }

    const deep = deepIdx >= 0 ? toFiniteNumber(row[deepIdx]) : null;
    const light = lightIdx >= 0 ? toFiniteNumber(row[lightIdx]) : null;
    const rem = remIdx >= 0 ? toFiniteNumber(row[remIdx]) : null;
    const totalSleep = sleepIdx >= 0 ? toFiniteNumber(row[sleepIdx]) : null;
    const dMin = deep !== null && deep > 0 ? normalizeSleepMinutes(deep) : undefined;
    const lMin = light !== null && light > 0 ? normalizeSleepMinutes(light) : undefined;
    const rMin = rem !== null && rem > 0 ? normalizeSleepMinutes(rem) : undefined;
    const tMin =
      totalSleep !== null && totalSleep > 0
        ? normalizeSleepMinutes(totalSleep)
        : (dMin ?? 0) + (lMin ?? 0) + (rMin ?? 0) > 0
          ? (dMin ?? 0) + (lMin ?? 0) + (rMin ?? 0)
          : undefined;
    if (tMin !== undefined && tMin > 0) {
      day.sleepMinutes = Math.max(day.sleepMinutes ?? 0, tMin);
      if (dMin !== undefined) day.deepSleepMinutes = dMin;
      if (lMin !== undefined) day.lightSleepMinutes = lMin;
      if (rMin !== undefined) day.remSleepMinutes = rMin;
      parsedRecords++;
    }
    if (sleepScoreIdx >= 0) {
      const sc = toFiniteNumber(row[sleepScoreIdx]);
      if (sc !== null && sc >= 0 && sc <= 100) day.sleepScore = Math.round(sc);
    }
    if (rhrIdx >= 0) {
      const rhr = toFiniteNumber(row[rhrIdx]);
      if (rhr !== null && rhr >= 25 && rhr <= 200) {
        day.restingHeartRate = Math.round(rhr);
        parsedRecords++;
      }
    }
    if (avgHrIdx >= 0) {
      const hr = toFiniteNumber(row[avgHrIdx]);
      if (hr !== null && hr >= 25 && hr <= 240) {
        day.hrValues.push(hr);
        parsedRecords++;
      }
    }
  }

  return parsedRecords;
}

export async function parseMiFitnessFiles(files: FileList | File[]): Promise<MiFitnessImportReport> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new Error('No files selected.');
  }

  const dayMap = new Map<string, DayAccumulator>();
  const cardioList: ImportedCardioWorkout[] = [];
  const seenExternalIds = new Set<string>();
  const filesProcessed: string[] = [];
  const warnings: string[] = [];

  for (const file of fileArray) {
    const nameLower = file.name.toLowerCase();
    if (nameLower.endsWith('.zip')) {
      const zip = await JSZip.loadAsync(file);
      const csvEntries = Object.values(zip.files).filter(
        (entry) =>
          !entry.dir &&
          entry.name.toLowerCase().endsWith('.csv') &&
          !entry.name.includes('__MACOSX'),
      );
      if (csvEntries.length === 0) {
        warnings.push(`${file.name}: No CSV files found inside archive.`);
        continue;
      }
      for (const entry of csvEntries) {
        const text = await entry.async('string');
        const count = ingestCsvText(entry.name, text, dayMap, cardioList, seenExternalIds);
        if (count > 0) {
          filesProcessed.push(entry.name.split('/').pop() || entry.name);
        }
      }
    } else if (nameLower.endsWith('.csv') || file.type.includes('csv') || file.type === 'text/plain') {
      const text = await file.text();
      const count = ingestCsvText(file.name, text, dayMap, cardioList, seenExternalIds);
      if (count > 0) {
        filesProcessed.push(file.name);
      } else {
        warnings.push(`${file.name}: Unrecognized format or empty data.`);
      }
    } else {
      warnings.push(`${file.name}: Unsupported file type (expected .csv or .zip).`);
    }
  }

  const now = Date.now();
  const dailyMetrics: DailyHealthMetric[] = [];
  let latestWeightKg: number | undefined;
  let latestWeightTimestamp: number | undefined;

  for (const acc of dayMap.values()) {
    const avgHeartRate =
      acc.hrValues.length > 0
        ? Math.round(acc.hrValues.reduce((sum, v) => sum + v, 0) / acc.hrValues.length)
        : undefined;
    const steps =
      acc.aggregatedSteps !== undefined
        ? acc.aggregatedSteps
        : acc.intervalSteps > 0
          ? Math.min(300_000, acc.intervalSteps)
          : undefined;
    const activeCalories =
      acc.aggregatedCalories !== undefined
        ? acc.aggregatedCalories
        : acc.intervalCalories > 0
          ? Math.min(30_000, acc.intervalCalories)
          : undefined;

    if (
      acc.sleepMinutes === undefined &&
      acc.restingHeartRate === undefined &&
      avgHeartRate === undefined &&
      steps === undefined &&
      activeCalories === undefined &&
      acc.weightKg === undefined
    ) {
      continue;
    }

    if (acc.weightKg !== undefined && acc.weightTimestamp !== undefined) {
      if (latestWeightTimestamp === undefined || acc.weightTimestamp > latestWeightTimestamp) {
        latestWeightKg = acc.weightKg;
        latestWeightTimestamp = acc.weightTimestamp;
      }
    }

    dailyMetrics.push({
      date: acc.date,
      ...(acc.sleepMinutes !== undefined ? { sleepMinutes: acc.sleepMinutes } : {}),
      ...(acc.deepSleepMinutes !== undefined ? { deepSleepMinutes: acc.deepSleepMinutes } : {}),
      ...(acc.remSleepMinutes !== undefined ? { remSleepMinutes: acc.remSleepMinutes } : {}),
      ...(acc.lightSleepMinutes !== undefined ? { lightSleepMinutes: acc.lightSleepMinutes } : {}),
      ...(acc.sleepScore !== undefined ? { sleepScore: acc.sleepScore } : {}),
      ...(acc.restingHeartRate !== undefined ? { restingHeartRate: acc.restingHeartRate } : {}),
      ...(avgHeartRate !== undefined ? { avgHeartRate } : {}),
      ...(steps !== undefined ? { steps } : {}),
      ...(activeCalories !== undefined ? { activeCalories } : {}),
      ...(acc.weightKg !== undefined ? { weightKg: acc.weightKg } : {}),
      ...(acc.weightTimestamp !== undefined ? { weightTimestamp: acc.weightTimestamp } : {}),
      source: 'mi_fitness_csv',
      updatedAt: now,
    });
  }

  dailyMetrics.sort((a, b) => b.date.localeCompare(a.date));
  cardioList.sort((a, b) => b.timestamp - a.timestamp);

  if (dailyMetrics.length === 0 && cardioList.length === 0) {
    throw new Error(
      'No Mi Fitness sleep, heart rate, steps, weight, or sport records were detected in the selected files.',
    );
  }

  return {
    payload: {
      dailyMetrics,
      cardioWorkouts: cardioList,
      latestWeightKg,
      latestWeightTimestamp,
      source: 'mi_fitness_csv',
      syncedAt: now,
    },
    filesProcessed,
    warnings,
  };
}
