/**
 * L2 surveillance correlation — bump threat when EW signals co-locate
 * with tracks and CCTV sensors; emit fused hypotheses.
 */

import { associateEntities, haversineM, type AssociationOptions } from './association';
import { filterByMaxClassification, maxClassification } from './classification';
import {
  type AssociationLink,
  type PolybolosEntity,
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
} from './types';

const THREAT_RANK: Record<ThreatLevel, number> = {
  [ThreatLevel.NONE]: 0,
  [ThreatLevel.LOW]: 1,
  [ThreatLevel.ELEVATED]: 2,
  [ThreatLevel.HIGH]: 3,
  [ThreatLevel.CRITICAL]: 4,
};

function bumpThreat(current: ThreatLevel, min: ThreatLevel): ThreatLevel {
  return THREAT_RANK[current] >= THREAT_RANK[min] ? current : min;
}

export interface CorrelationResult {
  entities: PolybolosEntity[];
  links: AssociationLink[];
  hypotheses: PolybolosEntity[];
}

export interface CorrelationOptions extends AssociationOptions {
  /** Min L1 confidence to drive L2 threat bumps (default 0.5) */
  fuseConfidence?: number;
  /** Military / elevated track density radius (m) */
  clusterRadiusM?: number;
}

/**
 * Correlate EW signals with CCTV sensors and AIR/SEA tracks.
 * Mutates threat on matching signals and emits fused INTEL-style hypotheses
 * as EW EVENT entities (pre-L3); L3 AI wraps these into INTEL products.
 */
export function correlateSurveillance(
  entities: PolybolosEntity[],
  options: CorrelationOptions = {}
): CorrelationResult {
  const fuseConfidence = options.fuseConfidence ?? 0.5;
  const clusterRadiusM = options.clusterRadiusM ?? 25_000;

  const links = associateEntities(entities, options);
  const entityMap = new Map(entities.map((e) => [e.id, { ...e, properties: { ...e.properties } }]));

  const strong = links.filter((l) => l.confidence >= fuseConfidence);
  const hypotheses: PolybolosEntity[] = [];

  // Index peers per signal
  const signalPeers = new Map<string, { tracks: PolybolosEntity[]; sensors: PolybolosEntity[]; links: AssociationLink[] }>();

  for (const link of strong) {
    const a = entityMap.get(link.fromId);
    const b = entityMap.get(link.toId);
    if (!a || !b) continue;

    const signal = a.entityType === EntityType.SIGNAL ? a : b.entityType === EntityType.SIGNAL ? b : null;
    const peer = signal === a ? b : a;
    if (!signal) continue;

    if (!signalPeers.has(signal.id)) {
      signalPeers.set(signal.id, { tracks: [], sensors: [], links: [] });
    }
    const bucket = signalPeers.get(signal.id)!;
    bucket.links.push(link);
    if (peer.entityType === EntityType.TRACK) bucket.tracks.push(peer);
    if (peer.entityType === EntityType.SENSOR) bucket.sensors.push(peer);
  }

  for (const [signalId, peers] of signalPeers) {
    const signal = entityMap.get(signalId);
    if (!signal) continue;

    const militaryNearby = peers.tracks.filter(
      (t) =>
        t.threat === ThreatLevel.ELEVATED ||
        t.threat === ThreatLevel.HIGH ||
        t.threat === ThreatLevel.CRITICAL ||
        String(t.properties?.subtype || t.properties?.type || '').toLowerCase().includes('military')
    );

    let nextThreat = signal.threat;
    const reasons: string[] = [];

    if (peers.tracks.length >= 1) {
      nextThreat = bumpThreat(nextThreat, ThreatLevel.ELEVATED);
      reasons.push(`${peers.tracks.length} co-located track(s)`);
    }
    if (peers.sensors.length >= 1) {
      nextThreat = bumpThreat(nextThreat, ThreatLevel.ELEVATED);
      reasons.push(`${peers.sensors.length} surveillance sensor(s)`);
    }
    if (militaryNearby.length >= 1 && peers.sensors.length >= 1) {
      nextThreat = bumpThreat(nextThreat, ThreatLevel.HIGH);
      reasons.push('military track + CCTV cross-cue');
    }
    if (
      (signal.properties?.rf?.emitterClass === 'jammer' ||
        String(signal.properties?.rf?.emitterClass || '').includes('jam')) &&
      peers.tracks.length >= 3
    ) {
      nextThreat = bumpThreat(nextThreat, ThreatLevel.HIGH);
      reasons.push('jammer class + track density');
    }

    // Density: other jam signals in cluster
    const jamCluster = [...entityMap.values()].filter(
      (e) =>
        e.entityType === EntityType.SIGNAL &&
        e.id !== signal.id &&
        haversineM(signal.position.lat, signal.position.lng, e.position.lat, e.position.lng) <=
          clusterRadiusM
    );
    if (jamCluster.length >= 2) {
      nextThreat = bumpThreat(nextThreat, ThreatLevel.HIGH);
      reasons.push(`RF cluster n=${jamCluster.length + 1}`);
    }

    signal.threat = nextThreat;
    if (nextThreat === ThreatLevel.HIGH || nextThreat === ThreatLevel.CRITICAL) {
      signal.display = {
        ...signal.display,
        glow: true,
        scale: Math.max(signal.display.scale || 1, 1.35),
        color: nextThreat === ThreatLevel.CRITICAL ? '#FF1744' : '#FF6D00',
      };
    }
    entityMap.set(signalId, signal);

    if (reasons.length >= 2 || nextThreat === ThreatLevel.HIGH || nextThreat === ThreatLevel.CRITICAL) {
      const derivedFrom = [signal.id, ...peers.tracks.map((t) => t.id), ...peers.sensors.map((s) => s.id)];
      const classLevel = maxClassification(
        signal.classification,
        ...peers.tracks.map((t) => t.classification),
        ...peers.sensors.map((s) => s.classification)
      );

      hypotheses.push({
        id: `hyp-ew-${signal.id}`,
        name: `EW FUSION · ${signal.name}`,
        domain: Domain.EW,
        entityType: EntityType.EVENT,
        position: { ...signal.position },
        threat: nextThreat,
        classification: classLevel,
        source: {
          provider: 'polybolos-fusion',
          feed: 'l2-surveillance',
          originalId: signal.id,
          confidence: Math.min(
            1,
            peers.links.reduce((m, l) => Math.max(m, l.confidence), 0.5)
          ),
        },
        timestamp: new Date().toISOString(),
        properties: {
          rf: signal.properties?.rf,
          provenance: {
            derivedFrom,
            associationIds: peers.links.map((l) => l.id),
            summary: reasons.join('; '),
            confidence: peers.links[0]?.confidence,
          },
          associations: peers.links,
        },
        display: {
          color: nextThreat === ThreatLevel.CRITICAL ? '#FF1744' : '#FF9100',
          icon: 'dot-ew',
          layerType: 'circle',
          glow: true,
          scale: 1.4,
        },
      });
    }
  }

  // Attach associations onto signals
  for (const link of links) {
    for (const id of [link.fromId, link.toId]) {
      const e = entityMap.get(id);
      if (!e) continue;
      const existing = Array.isArray(e.properties.associations)
        ? (e.properties.associations as AssociationLink[])
        : [];
      if (!existing.find((x) => x.id === link.id)) {
        e.properties.associations = [...existing, link].slice(0, 12);
        entityMap.set(id, e);
      }
    }
  }

  // Mark fused hypothesis links
  const hypLinks: AssociationLink[] = hypotheses.map((h) => ({
    id: `assoc-hyp-${h.id}`,
    fromId: h.id,
    toId: String((h.properties.provenance as { derivedFrom?: string[] })?.derivedFrom?.[0] || h.id),
    kind: 'fused-hypothesis' as const,
    confidence: h.source.confidence,
    timestamp: h.timestamp,
    domain: Domain.EW,
    rationale: String((h.properties.provenance as { summary?: string })?.summary || 'L2 fusion'),
  }));

  return {
    entities: [...entityMap.values()],
    links: [...links, ...hypLinks],
    hypotheses,
  };
}

/** Ensure FOUO+ hypotheses never leak into a public UNCLASS export set. */
export function publicHypotheses(
  hypotheses: PolybolosEntity[],
  maxClass: Classification = Classification.UNCLASSIFIED
): PolybolosEntity[] {
  return filterByMaxClassification(hypotheses, maxClass);
}
