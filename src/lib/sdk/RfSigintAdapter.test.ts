import { describe, it, expect } from 'vitest';
import { RfSigintAdapter, translateRfDetection, validateSignalEntity } from './RfSigintAdapter';
import { Classification, Domain, EntityType, ThreatLevel } from './types';
import { correlateSurveillance } from './correlation';
import { createIntelProducts } from './intelProducts';
import { translateGpsJamming } from './PolybolosClient';

describe('translateRfDetection', () => {
  it('normalizes partner RF detections into EW SIGNAL entities', () => {
    const { entity, error } = translateRfDetection({
      id: 'R1',
      position: { lat: 48.1, lng: 11.5 },
      rf: {
        centerHz: 9_400_000_000,
        emitterClass: 'radar',
        bearingDeg: 210,
        dfQuality: 0.8,
      },
      classification: 'FOUO',
      threat: 'HIGH',
      confidence: 0.91,
    });
    expect(error).toBeUndefined();
    expect(entity?.domain).toBe(Domain.EW);
    expect(entity?.entityType).toBe(EntityType.SIGNAL);
    expect(entity?.classification).toBe(Classification.FOUO);
    expect(entity?.properties.rf?.centerHz).toBe(9_400_000_000);
    expect(entity?.id).toContain('rf-');
  });

  it('rejects detections without centerHz', () => {
    const { entity, error } = translateRfDetection({
      id: 'bad',
      position: { lat: 1, lng: 2 },
      rf: { centerHz: 0 },
    });
    expect(entity).toBeNull();
    expect(error).toMatch(/centerHz/);
  });
});

describe('RfSigintAdapter', () => {
  it('buffers accepted detections', () => {
    const adapter = new RfSigintAdapter('lab');
    const { accepted, errors } = adapter.ingest([
      {
        id: '1',
        position: { lat: 1, lng: 2 },
        rf: { centerHz: 1575e6, emitterClass: 'jammer' },
      },
      {
        id: '2',
        position: { lat: 1, lng: 2 },
        rf: { centerHz: -1 },
      },
    ]);
    expect(accepted).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(adapter.getEntityCount()).toBe(1);
  });
});

describe('validateSignalEntity', () => {
  it('requires rf.centerHz for SIGNAL entities', () => {
    const bad = validateSignalEntity({
      id: 's',
      entityType: EntityType.SIGNAL,
      properties: {},
    });
    expect(bad.ok).toBe(false);
  });
});

describe('translateGpsJamming + L2/L3 fusion', () => {
  it('creates jammer SIGNALS and fused INTEL products with provenance', () => {
    const signals = translateGpsJamming([
      { lat: 54.5, lng: 18.5, nac_p: 1, callsign: 'TEST1', severity: 'high' },
    ]);
    expect(signals[0].domain).toBe(Domain.EW);
    expect(signals[0].properties.rf?.emitterClass).toBe('jammer');

    const track = {
      id: 'osiris-air-m1',
      name: 'MIL1',
      domain: Domain.AIR,
      entityType: EntityType.TRACK,
      position: { lat: 54.505, lng: 18.51 },
      threat: ThreatLevel.ELEVATED,
      classification: Classification.UNCLASSIFIED,
      source: { provider: 'osiris', feed: 'flights-military', confidence: 0.9 },
      timestamp: new Date().toISOString(),
      properties: { subtype: 'military' },
      display: { color: '#f00', icon: 'plane', layerType: 'symbol' as const },
    };

    const sensor = {
      id: 'osiris-sensor-cctv-1',
      name: 'CAM1',
      domain: Domain.LAND,
      entityType: EntityType.SENSOR,
      position: { lat: 54.502, lng: 18.508 },
      threat: ThreatLevel.NONE,
      classification: Classification.UNCLASSIFIED,
      source: { provider: 'osiris', feed: 'cctv-network', confidence: 1 },
      timestamp: new Date().toISOString(),
      properties: {},
      display: { color: '#0f0', icon: 'dot', layerType: 'circle' as const },
    };

    const { entities, links, hypotheses } = correlateSurveillance(
      [...signals, track, sensor],
      { maxDistanceM: 50_000, fuseConfidence: 0.3 }
    );

    expect(links.length).toBeGreaterThan(0);
    const fusedSignal = entities.find((e) => e.id === signals[0].id);
    expect(fusedSignal?.threat).not.toBe(ThreatLevel.NONE);

    const intel = createIntelProducts(hypotheses.length ? hypotheses : signals.map((s) => ({
      ...s,
      properties: {
        ...s.properties,
        provenance: { derivedFrom: [s.id, track.id, sensor.id], summary: 'test fusion' },
      },
    })));
    expect(intel[0].entityType).toBe(EntityType.INTEL);
    expect(intel[0].properties.provenance?.derivedFrom?.length).toBeGreaterThan(0);
  });
});
