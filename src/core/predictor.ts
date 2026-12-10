import type { PredictionResult, SensorId } from './types';

const MIN_SAMPLES = 10;
const WINDOW_SIZE = 20;
const PROJECTION_STEPS = 15;
const MIN_SIGNIFICANT_SLOPE_PER_STEP = 1e-4;
const MAX_REPORTED_TTT_SEC = 3600;

export function formatTimeToTrip(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return 'SAFE';
  }
  if (seconds === 0) {
    return 'TRIPPED';
  }
  const clamped = Math.min(Math.round(seconds), MAX_REPORTED_TTT_SEC);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes least-squares linear regression over the most recent samples and
 * projects future values plus estimated time-to-trip.
 * Strictly guards against NaN, Infinity, and cold-start under-sampling.
 */
export function computePrediction(
  sensorId: SensorId,
  samples: readonly number[],
  tripHigh: number,
  tripLow: number,
  stepIntervalSec = 0.8
): PredictionResult {
  const cleanSamples = samples.filter((v) => Number.isFinite(v));
  const sampleCount = cleanSamples.length;

  if (sampleCount < MIN_SAMPLES || !(stepIntervalSec > 0)) {
    return {
      sensorId,
      ready: false,
      sampleCount,
      minSamples: MIN_SAMPLES,
      slopePerSec: 0,
      projectedValues: [],
      timeToTripSec: null,
      tripDirection: null,
      statusLabel: `BUFFERING (${sampleCount}/${MIN_SAMPLES})`,
    };
  }

  const slice = cleanSamples.slice(-WINDOW_SIZE);
  const n = slice.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;

  for (let i = 0; i < n; i++) {
    const y = slice[i];
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }

  const denom = n * sumXX - sumX * sumX;
  const slopePerStep = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slopePerStep * sumX) / n;

  const safeSlopePerStep = Number.isFinite(slopePerStep) ? slopePerStep : 0;
  const safeIntercept = Number.isFinite(intercept)
    ? intercept
    : slice[n - 1];
  const currentValue = slice[n - 1];

  const projectedValues: number[] = [];
  for (let step = 1; step <= PROJECTION_STEPS; step++) {
    const val = safeIntercept + safeSlopePerStep * (n - 1 + step);
    projectedValues.push(Number.isFinite(val) ? val : currentValue);
  }

  const slopePerSec = safeSlopePerStep / stepIntervalSec;

  // Already past trip limits?
  if (currentValue >= tripHigh) {
    return {
      sensorId,
      ready: true,
      sampleCount,
      minSamples: MIN_SAMPLES,
      slopePerSec,
      projectedValues,
      timeToTripSec: 0,
      tripDirection: 'high',
      statusLabel: 'TRIPPED HIGH',
    };
  }
  if (currentValue <= tripLow) {
    return {
      sensorId,
      ready: true,
      sampleCount,
      minSamples: MIN_SAMPLES,
      slopePerSec,
      projectedValues,
      timeToTripSec: 0,
      tripDirection: 'low',
      statusLabel: 'TRIPPED LOW',
    };
  }

  let timeToTripSec: number | null = null;
  let tripDirection: 'high' | 'low' | null = null;

  if (safeSlopePerStep > MIN_SIGNIFICANT_SLOPE_PER_STEP) {
    const stepsToHigh = (tripHigh - currentValue) / safeSlopePerStep;
    const secToHigh = stepsToHigh * stepIntervalSec;
    if (Number.isFinite(secToHigh) && secToHigh > 0 && secToHigh <= MAX_REPORTED_TTT_SEC) {
      timeToTripSec = secToHigh;
      tripDirection = 'high';
    }
  } else if (safeSlopePerStep < -MIN_SIGNIFICANT_SLOPE_PER_STEP) {
    const stepsToLow = (tripLow - currentValue) / safeSlopePerStep;
    const secToLow = stepsToLow * stepIntervalSec;
    if (Number.isFinite(secToLow) && secToLow > 0 && secToLow <= MAX_REPORTED_TTT_SEC) {
      timeToTripSec = secToLow;
      tripDirection = 'low';
    }
  }

  const statusLabel =
    timeToTripSec !== null
      ? `TRIP IN ${formatTimeToTrip(timeToTripSec)}`
      : 'SAFE';

  return {
    sensorId,
    ready: true,
    sampleCount,
    minSamples: MIN_SAMPLES,
    slopePerSec,
    projectedValues,
    timeToTripSec,
    tripDirection,
    statusLabel,
  };
}
