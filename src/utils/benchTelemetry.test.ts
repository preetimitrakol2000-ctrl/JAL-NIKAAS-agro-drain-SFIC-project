import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBenchTelemetryToLocation, nodeKeyToNodeCode, nodeCodeToNodeKey } from './benchTelemetry';
import { INITIAL_LOCATIONS } from '../data/seedData';
import { DEFAULT_THRESHOLDS } from './riskEngine';
import { BenchTelemetryReading } from '../types';

const baseNodeN1 = INITIAL_LOCATIONS.find((l) => l.nodeCode === 'JN-001')!;

test('nodeKeyToNodeCode and nodeCodeToNodeKey convert keys reliably', () => {
  assert.equal(nodeKeyToNodeCode('N1'), 'JN-001');
  assert.equal(nodeKeyToNodeCode('n12'), 'JN-012');
  assert.equal(nodeKeyToNodeCode('JN-004'), 'JN-004');
  assert.equal(nodeCodeToNodeKey('JN-001'), 'N1');
  assert.equal(nodeCodeToNodeKey('JN-012'), 'N12');
});

test('applyBenchTelemetryToLocation sets NORMAL and PI_BENCH source on safe gravity drainage', () => {
  const cleanNode = {
    ...baseNodeN1,
    beaconState: { isActive: false, mode: 'OFF' as const, buzzerActive: false },
  };
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 32,
    downstreamLevelCm: 18,
    differentialCm: 14,
    rateOfRiseCmHr: 0.2,
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(cleanNode, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.telemetrySource, 'PI_BENCH');
  assert.equal(updated.riskLevel, 'NORMAL');
  assert.equal(updated.differentialLevelCm, 14);
  assert.equal(updated.hydraulicState, 'STEADY');
  assert.equal(updated.beaconState.isActive, false);
});

test('applyBenchTelemetryToLocation triggers DANGER and BACKFLOWING when downstream exceeds farm', () => {
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 55,
    downstreamLevelCm: 68,
    differentialCm: -13,
    rateOfRiseCmHr: 1.5,
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(baseNodeN1, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.riskLevel, 'DANGER');
  assert.equal(updated.hydraulicState, 'BACKFLOWING');
  assert.equal(updated.beaconState.isActive, true);
  assert.equal(updated.beaconState.buzzerActive, true);
});

test('applyBenchTelemetryToLocation triggers CRITICAL when floatTripped is true', () => {
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 40,
    downstreamLevelCm: 20,
    differentialCm: 20,
    rateOfRiseCmHr: 0.4,
    floatTripped: true,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(baseNodeN1, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.riskLevel, 'CRITICAL');
  assert.equal(updated.floatSwitch.status, 'TRIPPED');
  assert.equal(updated.beaconState.isActive, true);
});

test('applyBenchTelemetryToLocation flags SENSOR_FAULT on null, sensorFault, or out-of-range readings', () => {
  const nullReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: null,
    downstreamLevelCm: 20,
    differentialCm: null,
    rateOfRiseCmHr: 0,
    sensorFault: true,
    faultReason: 'Ultrasonic echo lost on S1',
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const faulted = applyBenchTelemetryToLocation(baseNodeN1, nullReading, DEFAULT_THRESHOLDS);
  assert.equal(faulted.riskLevel, 'SENSOR_FAULT');
  assert.equal(faulted.farmSideSensor.status, 'FAULT');
  assert.match(faulted.riskReason, /Ultrasonic echo lost on S1/);

  const outOfRangeReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 520,
    downstreamLevelCm: 20,
    differentialCm: 500,
    rateOfRiseCmHr: 0,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const outOfRange = applyBenchTelemetryToLocation(baseNodeN1, outOfRangeReading, DEFAULT_THRESHOLDS);
  assert.equal(outOfRange.riskLevel, 'SENSOR_FAULT');
});

test('applyBenchTelemetryToLocation clears beacon once mitigation eligibility is satisfied', () => {
  const alarmedNode = {
    ...baseNodeN1,
    beaconState: { isActive: true, mode: 'FLASHING_RED' as const, buzzerActive: true, holdSecondsRemaining: 0 },
  };
  const safeReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 30, // < 50 - 5 = 45
    downstreamLevelCm: 15, // diff = +15 > 4
    differentialCm: 15,
    rateOfRiseCmHr: -0.5, // <= 0.5
    velocityMs: 0.45, // >= 0.15
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const cleared = applyBenchTelemetryToLocation(alarmedNode, safeReading, DEFAULT_THRESHOLDS);
  assert.equal(cleared.riskLevel, 'NORMAL');
  assert.equal(cleared.beaconState.isActive, false);
  assert.equal(cleared.beaconState.mode, 'OFF');
});
