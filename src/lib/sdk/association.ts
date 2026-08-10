/**
 * L1 spatiotemporal association — link SIGNAL ↔ TRACK / SENSOR / SIGNAL.
 */

import {
  type AssociationLink,
  type PolybolosEntity,
  AssociationKind,
  Domain,
  EntityType,
} from './types';

export interface AssociationOptions {
  /** Max association distance in meters (default 50 km) */
  maxDistanceM?: number;
  /** Max time delta between observations in ms (default 30 min) */
  maxTimeDeltaMs?: number;
  /** Bearing cone half-angle in degrees when DF bearing is present (default 30) */
  bearingConeDeg?: number;
  /** Minimum confidence to emit a link (default 0.35) */
  minConfidence?: number;
  /** Cap associations emitted (default 200) */
  maxLinks?: number;
}

const DEFAULTS: Required<AssociationOptions> = {
  maxDistanceM: 50_000,
  maxTimeDeltaMs: 30 * 60 * 1000,
  bearingConeDeg: 30,
  minConfidence: 0.35,
  maxLinks: 200,
};

/** Haversine distance in meters. */
export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing from point A to B (degrees true, 0–360). */
export function bearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lng2 - lng1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angularDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function kindFor(a: PolybolosEntity, b: PolybolosEntity): AssociationKind {
  const types = new Set([a.entityType, b.entityType]);
  if (types.has(EntityType.SIGNAL) && types.has(EntityType.TRACK)) return 'signal-track';
  if (types.has(EntityType.SIGNAL) && types.has(EntityType.SENSOR)) return 'signal-sensor';
  if (a.entityType === EntityType.SIGNAL && b.entityType === EntityType.SIGNAL) return 'signal-signal';
  if (types.has(EntityType.TRACK) && types.has(EntityType.SENSOR)) return 'track-sensor';
  return 'fused-hypothesis';
}

function scorePair(
  a: PolybolosEntity,
  b: PolybolosEntity,
  opts: Required<AssociationOptions>
): { confidence: number; distanceM: number; rationale: string } | null {
  const distanceM = haversineM(a.position.lat, a.position.lng, b.position.lat, b.position.lng);
  if (distanceM > opts.maxDistanceM) return null;

  const tA = Date.parse(a.timestamp) || 0;
  const tB = Date.parse(b.timestamp) || 0;
  if (tA && tB && Math.abs(tA - tB) > opts.maxTimeDeltaMs) return null;

  const distScore = 1 - distanceM / opts.maxDistanceM;
  let confidence = distScore * 0.7 + Math.min(a.source.confidence, b.source.confidence) * 0.3;
  const rationales: string[] = [`Δ=${Math.round(distanceM)}m`];

  // DF bearing cone: if either SIGNAL has a bearing, require the peer to fall in cone
  const signal = a.entityType === EntityType.SIGNAL ? a : b.entityType === EntityType.SIGNAL ? b : null;
  const peer = signal === a ? b : a;
  const bearing = signal?.properties?.rf?.bearingDeg;
  if (signal && typeof bearing === 'number' && Number.isFinite(bearing)) {
    const actual = bearingDeg(
      signal.position.lat,
      signal.position.lng,
      peer.position.lat,
      peer.position.lng
    );
    const diff = angularDiff(bearing, actual);
    const dfQ = signal.properties?.rf?.dfQuality ?? 0.5;
    if (diff > opts.bearingConeDeg) return null;
    confidence *= 0.6 + 0.4 * (1 - diff / opts.bearingConeDeg) * dfQ;
    rationales.push(`DF Δ=${diff.toFixed(0)}°`);
  }

  // Same-emitter hypothesis: similar center frequency boosts signal-signal links
  if (a.entityType === EntityType.SIGNAL && b.entityType === EntityType.SIGNAL) {
    const f1 = a.properties?.rf?.centerHz;
    const f2 = b.properties?.rf?.centerHz;
    if (typeof f1 === 'number' && typeof f2 === 'number' && f1 > 0 && f2 > 0) {
      const rel = Math.abs(f1 - f2) / Math.max(f1, f2);
      if (rel < 0.05) {
        confidence = Math.min(1, confidence + 0.15);
        rationales.push('freq-match');
      }
    }
  }

  confidence = Math.max(0, Math.min(1, confidence));
  if (confidence < opts.minConfidence) return null;

  return { confidence, distanceM, rationale: rationales.join(' · ') };
}

/**
 * Build L1 association edges among EW signals, tracks, and sensors.
 */
export function associateEntities(
  entities: PolybolosEntity[],
  options: AssociationOptions = {}
): AssociationLink[] {
  const opts = { ...DEFAULTS, ...options };
  const signals = entities.filter((e) => e.entityType === EntityType.SIGNAL);
  const tracks = entities.filter((e) => e.entityType === EntityType.TRACK);
  const sensors = entities.filter((e) => e.entityType === EntityType.SENSOR);

  const candidates: Array<[PolybolosEntity, PolybolosEntity]> = [];

  for (const s of signals) {
    for (const t of tracks) candidates.push([s, t]);
    for (const sens of sensors) candidates.push([s, sens]);
  }
  // Pairwise signals (same-emitter hypotheses) — O(n²) capped by sampling
  const signalSample = signals.slice(0, 80);
  for (let i = 0; i < signalSample.length; i++) {
    for (let j = i + 1; j < signalSample.length; j++) {
      candidates.push([signalSample[i], signalSample[j]]);
    }
  }

  const links: AssociationLink[] = [];
  const seen = new Set<string>();

  for (const [a, b] of candidates) {
    const scored = scorePair(a, b, opts);
    if (!scored) continue;

    const [from, to] = a.id < b.id ? [a, b] : [b, a];
    const id = `assoc-${from.id}-${to.id}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const kind = kindFor(a, b);
    links.push({
      id,
      fromId: from.id,
      toId: to.id,
      kind,
      confidence: Number(scored.confidence.toFixed(3)),
      distanceM: Math.round(scored.distanceM),
      timestamp: new Date().toISOString(),
      domain: Domain.EW,
      rationale: scored.rationale,
    });
  }

  links.sort((x, y) => y.confidence - x.confidence);
  return links.slice(0, opts.maxLinks);
}

/** Attach association stubs onto SIGNAL entity properties for COP consumers. */
export function applyAssociationsToEntities(
  entities: PolybolosEntity[],
  links: AssociationLink[]
): PolybolosEntity[] {
  const byEntity = new Map<string, AssociationLink[]>();
  for (const link of links) {
    if (!byEntity.has(link.fromId)) byEntity.set(link.fromId, []);
    if (!byEntity.has(link.toId)) byEntity.set(link.toId, []);
    byEntity.get(link.fromId)!.push(link);
    byEntity.get(link.toId)!.push(link);
  }

  return entities.map((e) => {
    const assocs = byEntity.get(e.id);
    if (!assocs?.length) return e;
    return {
      ...e,
      properties: {
        ...e.properties,
        associations: assocs.slice(0, 12),
      },
    };
  });
}
