/**
 * Jal-Nikaas: Live Raspberry Pi Bench Telemetry Adapter
 *
 * Maps incoming bench hardware payloads onto a LocationData record while feeding
 * all values through riskEngine.ts helpers (computeDifferential, computeRateOfRise,
 * evaluateLocationRisk, classifyHydraulicState, diagnoseBlockage, checkMitigationEligibility).
 */

import {
  BenchTelemetryReading,
  FlowDirection,
  LocationData,
  RiskThresholdConfig,
} from '../types';
import {
  DEFAULT_THRESHOLDS,
  checkMitigationEligibility,
  classifyHydraulicState,
  computeDifferential,
  computeRateOfRise,
  diagnoseBlockage,
  evaluateLocationRisk,
} from './riskEngine';

export const BENCH_NODE_KEYS = [
  'N1',
  'N2',
  'N3',
  'N4',
  'N5',
  'N6',
  'N7',
  'N8',
  'N9',
  'N10',
  'N11',
  'N12',
] as const;

export function nodeKeyToNodeCode(nodeKey: string): string {
  const normalized = nodeKey.trim().toUpperCase();
  if (/^JN-\d{3}$/.test(normalized)) return normalized;
  const match = /^N(\d{1,2})$/.exec(normalized);
  if (!match) return 'JN-001';
  const num = Number(match[1]);
  return `JN-${String(num).padStart(3, '0')}`;
}

export function nodeCodeToNodeKey(nodeCode: string): string {
  const normalized = nodeCode.trim().toUpperCase();
  if (/^N\d{1,2}$/.test(normalized)) return normalized;
  const match = /^JN-(\d{3})$/.exec(normalized);
  if (!match) return 'N1';
  return `N${Number(match[1])}`;
}

function isValidPhysicalLevel(val: number | null | undefined): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 450;
}

/**
 * Applies a live Raspberry Pi bench reading to a LocationData object using the
 * deterministic riskEngine.ts pipeline.
 */
export function applyBenchTelemetryToLocation(
  loc: LocationData,
  reading: BenchTelemetryReading,
  thresholds: RiskThresholdConfig = DEFAULT_THRESHOLDS
): LocationData {
  const readingTimestamp = reading.timestamp || new Date().toISOString();
  const explicitFault = Boolean(reading.sensorFault);

  const rawFarm = reading.farmLevelCm;
  const rawDown = reading.downstreamLevelCm;

  const farmValid = !explicitFault && isValidPhysicalLevel(rawFarm);
  const downValid = !explicitFault && isValidPhysicalLevel(rawDown);

  const farmLevelNumber = typeof rawFarm === 'number' && Number.isFinite(rawFarm) ? Number(rawFarm.toFixed(1)) : null;
  const downLevelNumber = typeof rawDown === 'number' && Number.isFinite(rawDown) ? Number(rawDown.toFixed(1)) : null;

  const updatedFarmSensor = {
    ...loc.farmSideSensor,
    levelCm: farmLevelNumber,
    status: explicitFault || farmLevelNumber === null || !isValidPhysicalLevel(farmLevelNumber)
      ? ('FAULT' as const)
      : ('OK' as const),
    lastReadingTime: readingTimestamp,
  };

  const updatedDownstreamSensor = {
    ...loc.downstreamSensor,
    levelCm: downLevelNumber,
    status: explicitFault || downLevelNumber === null || !isValidPhysicalLevel(downLevelNumber)
      ? ('FAULT' as const)
      : ('OK' as const),
    lastReadingTime: readingTimestamp,
  };

  const differential = computeDifferential(
    updatedFarmSensor.levelCm,
    updatedDownstreamSensor.levelCm
  );

  // Determine flow velocity & direction:
  // Use measured velocityMs if provided by the bench rig; otherwise infer nominal
  // directional flow from the ultrasonic differential so stale simulated directions
  // (such as REVERSED from an earlier demo preset) do not persist erroneously.
  let velocityMs: number;
  let direction: FlowDirection;
  let isDirectlyMeasured = loc.flowSensor.isDirectlyMeasured;

  if (typeof reading.velocityMs === 'number' && Number.isFinite(reading.velocityMs)) {
    velocityMs = Number(reading.velocityMs.toFixed(2));
    if (velocityMs < 0 || (differential !== null && differential <= 0 && velocityMs <= 0)) {
      direction = 'REVERSED';
    } else if (velocityMs < thresholds.flowVelocityMinThresholdMs) {
      direction = 'REDUCED';
    } else {
      direction = 'DOWNSTREAM';
    }
    isDirectlyMeasured = true;
  } else if (farmValid && downValid && differential !== null) {
    if (differential <= 0) {
      velocityMs = -0.15;
      direction = 'REVERSED';
    } else if (differential < 4) {
      velocityMs = 0.14;
      direction = 'REDUCED';
    } else {
      velocityMs = Number(
        Math.min(0.95, Math.max(0.25, Math.sqrt(differential / 100) * 0.85)).toFixed(2)
      );
      direction = 'DOWNSTREAM';
    }
    isDirectlyMeasured = false;
  } else {
    velocityMs = 0;
    direction = 'UNKNOWN';
    isDirectlyMeasured = false;
  }

  const dischargeLs = Math.round(velocityMs * 1000);
  const updatedFlowSensor = {
    ...loc.flowSensor,
    velocityMs,
    dischargeLs,
    dischargeM3s: Number((dischargeLs / 1000).toFixed(2)),
    direction,
    isDirectlyMeasured,
    status: explicitFault ? ('FAULT' as const) : ('OK' as const),
  };

  const updatedFloatSwitch = reading.floatTripped
    ? {
        status: 'TRIPPED' as const,
        lastTrippedAt: readingTimestamp,
      }
    : {
        status: 'NORMAL' as const,
      };

  const effectiveFarmForFreeboard = farmLevelNumber ?? loc.totalChannelDepthCm;
  const freeboardCm =
    typeof reading.freeboardCm === 'number' && Number.isFinite(reading.freeboardCm)
      ? Math.max(0, Number(reading.freeboardCm.toFixed(1)))
      : farmLevelNumber !== null
      ? Math.max(0, Number((loc.totalChannelDepthCm - effectiveFarmForFreeboard).toFixed(1)))
      : 0;

  // Append valid telemetry point to history and compute rate-of-rise via riskEngine when omitted
  let updatedHistory = loc.history;
  if (farmValid && downValid && differential !== null) {
    const lastHist = loc.history[loc.history.length - 1];
    const shouldAppend =
      !lastHist ||
      lastHist.timestamp !== readingTimestamp ||
      lastHist.farmLevel !== farmLevelNumber ||
      lastHist.downstreamLevel !== downLevelNumber;

    if (shouldAppend) {
      updatedHistory = [
        ...loc.history.slice(1),
        {
          timestamp: readingTimestamp,
          farmLevel: farmLevelNumber!,
          downstreamLevel: downLevelNumber!,
          differential,
          flowVelocityMs: velocityMs,
          dischargeLs,
          rainfallMm: lastHist?.rainfallMm ?? 0,
        },
      ];
    }
  }

  const rateOfRiseCmHr =
    typeof reading.rateOfRiseCmHr === 'number' && Number.isFinite(reading.rateOfRiseCmHr)
      ? Number(reading.rateOfRiseCmHr.toFixed(2))
      : computeRateOfRise(updatedHistory);

  // Run full riskEngine.ts evaluation pipeline
  const evalResult = evaluateLocationRisk(
    updatedFarmSensor,
    updatedDownstreamSensor,
    updatedFlowSensor,
    rateOfRiseCmHr,
    updatedFloatSwitch,
    freeboardCm,
    thresholds
  );

  const riskReason =
    evalResult.riskLevel === 'SENSOR_FAULT' && reading.faultReason
      ? `${evalResult.reason} (${reading.faultReason})`
      : evalResult.reason;

  const hydraulicResult =
    farmValid && downValid
      ? classifyHydraulicState(
          farmLevelNumber!,
          downLevelNumber!,
          rateOfRiseCmHr,
          velocityMs,
          direction,
          freeboardCm
        )
      : {
          hydraulicState: loc.hydraulicState,
          hydraulicReason:
            reading.faultReason ||
            'Live Pi bench sensor fault or out-of-range reading; hydraulic state unverified.',
        };

  const diag =
    farmValid && downValid && differential !== null
      ? diagnoseBlockage(
          loc.nodeCode,
          loc.localityName,
          loc.blockageDiagnosis.affectedSegment,
          loc.blockageDiagnosis.segmentInterval,
          loc.blockageDiagnosis.estimatedDistanceMeters,
          farmLevelNumber!,
          downLevelNumber!,
          differential,
          velocityMs,
          dischargeLs,
          rateOfRiseCmHr,
          thresholds
        )
      : loc.blockageDiagnosis;

  const mitigationMet =
    farmValid && differential !== null
      ? checkMitigationEligibility(
          farmLevelNumber!,
          differential,
          velocityMs,
          rateOfRiseCmHr,
          thresholds
        )
      : false;

  const shouldBeaconBeOn =
    evalResult.riskLevel !== 'SENSOR_FAULT' &&
    (evalResult.shouldActivateBeacon ||
      (loc.beaconState.isActive &&
        ((loc.beaconState.holdSecondsRemaining ?? 0) > 0 || !mitigationMet)));

  const channelCapacityPct =
    farmValid && farmLevelNumber !== null
      ? Math.min(100, Math.max(0, Math.round((farmLevelNumber / loc.totalChannelDepthCm) * 100)))
      : loc.channelCapacityPct;

  const rawSensorDistanceCm =
    farmValid && farmLevelNumber !== null
      ? Math.max(0, Number((loc.totalChannelDepthCm - farmLevelNumber).toFixed(1)))
      : loc.rawSensorDistanceCm;

  const sluiceGateStatus =
    differential !== null && differential <= 0
      ? ('CLOSED' as const)
      : diag.severity === 'SEVERE_BLOCKAGE' || diag.severity === 'CRITICAL_FAILURE'
      ? ('CHOKED' as const)
      : ('OPEN' as const);

  return {
    ...loc,
    telemetrySource: 'PI_BENCH',
    rawSensorDistanceCm,
    freeboardCm,
    channelCapacityPct,
    farmSideSensor: updatedFarmSensor,
    downstreamSensor: updatedDownstreamSensor,
    flowSensor: updatedFlowSensor,
    floatSwitch: updatedFloatSwitch,
    differentialLevelCm: differential ?? 0,
    rateOfRiseCmHr,
    riskLevel: evalResult.riskLevel,
    riskReason,
    hydraulicState: hydraulicResult.hydraulicState,
    hydraulicReason: hydraulicResult.hydraulicReason,
    blockageDiagnosis: diag,
    sluiceGateStatus,
    beaconState: {
      ...loc.beaconState,
      isActive: shouldBeaconBeOn,
      mode: shouldBeaconBeOn ? 'FLASHING_RED' : 'OFF',
      buzzerActive: evalResult.shouldActivateBeacon,
      activatedAt: shouldBeaconBeOn ? loc.beaconState.activatedAt || readingTimestamp : undefined,
      lastMitigatedAt: !shouldBeaconBeOn && loc.beaconState.isActive ? readingTimestamp : loc.beaconState.lastMitigatedAt,
    },
    lastUpdated: reading.receivedAt || readingTimestamp,
    history: updatedHistory,
  };
}
