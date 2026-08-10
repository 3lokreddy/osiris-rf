import { describe, it, expect } from 'vitest';
import {
  associateEntities,
  bearingDeg,
  haversineM,
} from './association';
import {
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
  type PolybolosEntity,
} from './types';

function entity(partial: Partial<PolybolosEntity> & Pick<PolybolosEntity, 'id' | 'entityType' | 'position'>): PolybolosEntity {
  return {
    name: partial.name || partial.id,
    domain: partial.domain || Domain.EW,
    threat: partial.threat || ThreatLevel.ELEVATED,
    classification: partial.classification || Classification.UNCLASSIFIED,
    source: partial.source || { provider: 'test', feed: 'unit', confidence: 0.9 },
    timestamp: partial.timestamp || new Date().toISOString(),
    properties: partial.properties || {},
    display: partial.display || { color: '#fff', icon: 'dot', layerType: 'circle' },
    ...partial,
  };
}

describe('haversineM', () => {
  it('measures ~111 km per degree latitude', () => {
    const d = haversineM(0, 0, 1, 0);
    expect(d).toBeGreaterThan(110_000);
    expect(d).toBeLessThan(112_000);
  });
});

describe('bearingDeg', () => {
  it('points roughly east along the equator', () => {
    const b = bearingDeg(0, 0, 0, 1);
    expect(b).toBeGreaterThan(80);
    expect(b).toBeLessThan(100);
  });
});

describe('associateEntities', () => {
  it('links a jammer SIGNAL to a nearby TRACK', () => {
    const signal = entity({
      id: 'sig-1',
      entityType: EntityType.SIGNAL,
      domain: Domain.EW,
      position: { lat: 54.5, lng: 18.5 },
      properties: {
        rf: { centerHz: 1_575_420_000, emitterClass: 'jammer' },
      },
    });
    const track = entity({
      id: 'trk-1',
      entityType: EntityType.TRACK,
      domain: Domain.AIR,
      position: { lat: 54.51, lng: 18.52 },
      properties: { subtype: 'military' },
    });

    const links = associateEntities([signal, track], { maxDistanceM: 50_000, minConfidence: 0.2 });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0].kind).toBe('signal-track');
    expect(links[0].confidence).toBeGreaterThan(0.2);
  });

  it('rejects pairs beyond the distance gate', () => {
    const signal = entity({
      id: 'sig-2',
      entityType: EntityType.SIGNAL,
      position: { lat: 0, lng: 0 },
      properties: { rf: { centerHz: 1e9, emitterClass: 'radar' } },
    });
    const track = entity({
      id: 'trk-2',
      entityType: EntityType.TRACK,
      domain: Domain.AIR,
      position: { lat: 20, lng: 20 },
    });
    const links = associateEntities([signal, track], { maxDistanceM: 10_000 });
    expect(links).toHaveLength(0);
  });

  it('applies DF bearing cone when present', () => {
    const signal = entity({
      id: 'sig-df',
      entityType: EntityType.SIGNAL,
      position: { lat: 0, lng: 0 },
      properties: {
        rf: { centerHz: 1e9, bearingDeg: 90, dfQuality: 0.9, emitterClass: 'comms' },
      },
    });
    const inCone = entity({
      id: 'trk-east',
      entityType: EntityType.TRACK,
      domain: Domain.AIR,
      position: { lat: 0.01, lng: 0.2 },
    });
    const outCone = entity({
      id: 'trk-north',
      entityType: EntityType.TRACK,
      domain: Domain.AIR,
      position: { lat: 0.2, lng: 0.01 },
    });

    const links = associateEntities([signal, inCone, outCone], {
      maxDistanceM: 50_000,
      bearingConeDeg: 25,
      minConfidence: 0.2,
    });
    const ids = links.map((l) => [l.fromId, l.toId].sort().join('|'));
    expect(ids.some((id) => id.includes('trk-east'))).toBe(true);
    expect(ids.some((id) => id.includes('trk-north'))).toBe(false);
  });
});
