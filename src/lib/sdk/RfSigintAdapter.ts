/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  POLYBOLOS SDK — RF / SIGINT Adapter                            ║
 * ║  Closed-source spectrum / DF detection → Polybolos SIGNAL       ║
 * ║                                                                 ║
 * ║  Accepts partner detection metadata only (no raw IQ / COMINT).  ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

import { parseClassification } from './classification';
import {
  type PolybolosEntity,
  type RfSigintDetection,
  type RfSignalProperties,
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
} from './types';

const THREAT_VALUES = new Set(Object.values(ThreatLevel));

function parseThreat(value: unknown): ThreatLevel {
  if (typeof value === 'string' && THREAT_VALUES.has(value as ThreatLevel)) {
    return value as ThreatLevel;
  }
  return ThreatLevel.ELEVATED;
}

function normalizeRf(rf: RfSignalProperties | undefined): RfSignalProperties | null {
  if (!rf || typeof rf.centerHz !== 'number' || !Number.isFinite(rf.centerHz) || rf.centerHz <= 0) {
    return null;
  }
  const out: RfSignalProperties = {
    centerHz: rf.centerHz,
    emitterClass: rf.emitterClass || 'unknown',
    modulation: rf.modulation || 'unknown',
  };
  if (typeof rf.bandwidthHz === 'number') out.bandwidthHz = rf.bandwidthHz;
  if (typeof rf.powerDbm === 'number') out.powerDbm = rf.powerDbm;
  if (typeof rf.snrDb === 'number') out.snrDb = rf.snrDb;
  if (typeof rf.bearingDeg === 'number') out.bearingDeg = ((rf.bearingDeg % 360) + 360) % 360;
  if (typeof rf.dfQuality === 'number') out.dfQuality = Math.max(0, Math.min(1, rf.dfQuality));
  return out;
}

function colorForEmitter(emitterClass: string | undefined): string {
  switch ((emitterClass || '').toLowerCase()) {
    case 'jammer':
      return '#FF1744';
    case 'radar':
      return '#FF9100';
    case 'comms':
      return '#7C4DFF';
    case 'ais':
      return '#00BCD4';
    case 'adsb':
      return '#00E5FF';
    default:
      return '#D500F9';
  }
}

export interface RfAdapterResult {
  entity: PolybolosEntity | null;
  error?: string;
}

/**
 * Translate a closed-source RF/SIGINT detection into a Polybolos SIGNAL entity.
 */
export function translateRfDetection(
  detection: RfSigintDetection,
  sourceProvider = 'partner-rf'
): RfAdapterResult {
  if (!detection?.id) return { entity: null, error: 'Missing detection id' };
  if (
    typeof detection.position?.lat !== 'number' ||
    typeof detection.position?.lng !== 'number' ||
    !Number.isFinite(detection.position.lat) ||
    !Number.isFinite(detection.position.lng)
  ) {
    return { entity: null, error: `Invalid position for ${detection.id}` };
  }

  const rf = normalizeRf(detection.rf);
  if (!rf) {
    return { entity: null, error: `Missing or invalid rf.centerHz for ${detection.id}` };
  }

  const classification = parseClassification(detection.classification);
  const threat = parseThreat(detection.threat);
  const confidence =
    typeof detection.confidence === 'number'
      ? Math.max(0, Math.min(1, detection.confidence))
      : 0.8;

  const emitter = String(rf.emitterClass || 'unknown');
  const mhz = (rf.centerHz / 1e6).toFixed(rf.centerHz >= 1e9 ? 3 : 2);

  const entity: PolybolosEntity = {
    id: `rf-${sourceProvider}-${detection.id}`,
    name: detection.name || `RF ${emitter.toUpperCase()} ${mhz} MHz`,
    domain: Domain.EW,
    entityType: EntityType.SIGNAL,
    position: {
      lat: detection.position.lat,
      lng: detection.position.lng,
      alt: detection.position.alt,
    },
    threat,
    classification,
    source: {
      provider: sourceProvider,
      feed: 'rf-sigint',
      originalId: detection.id,
      confidence,
    },
    timestamp: detection.timestamp || new Date().toISOString(),
    properties: {
      rf,
      observationWindow: detection.observationWindow,
      linkedTrackId: detection.linkedTrackId,
      ...(detection.properties || {}),
    },
    display: {
      color: colorForEmitter(emitter),
      icon: 'dot-ew',
      layerType: 'circle',
      glow: threat === ThreatLevel.HIGH || threat === ThreatLevel.CRITICAL || emitter === 'jammer',
      scale: threat === ThreatLevel.CRITICAL ? 1.5 : 1.2,
    },
  };

  return { entity };
}

export class RfSigintAdapter {
  private buffer = new Map<string, PolybolosEntity>();
  private provider: string;

  constructor(provider = 'partner-rf') {
    this.provider = provider;
  }

  /** Ingest one or many partner detections. */
  ingest(detections: RfSigintDetection | RfSigintDetection[]): {
    accepted: PolybolosEntity[];
    errors: string[];
  } {
    const list = Array.isArray(detections) ? detections : [detections];
    const accepted: PolybolosEntity[] = [];
    const errors: string[] = [];

    for (const d of list) {
      const { entity, error } = translateRfDetection(d, this.provider);
      if (!entity) {
        errors.push(error || 'Rejected detection');
        continue;
      }
      this.buffer.set(entity.id, entity);
      accepted.push(entity);
    }

    return { accepted, errors };
  }

  getEntities(): PolybolosEntity[] {
    return Array.from(this.buffer.values());
  }

  getEntityCount(): number {
    return this.buffer.size;
  }

  clear(): void {
    this.buffer.clear();
  }
}

/** Validate RF fields on a partial Polybolos entity during generic ingest. */
export function validateSignalEntity(
  entity: Partial<PolybolosEntity>
): { ok: true; rf: RfSignalProperties } | { ok: false; error: string } {
  if (entity.entityType && entity.entityType !== EntityType.SIGNAL && entity.domain !== Domain.EW) {
    return { ok: true, rf: { centerHz: 0 } }; // non-signal — skip RF validation
  }

  const wantsRf =
    entity.entityType === EntityType.SIGNAL ||
    entity.domain === Domain.EW ||
    !!(entity.properties as { rf?: unknown } | undefined)?.rf;

  if (!wantsRf) return { ok: true, rf: { centerHz: 0 } };

  const rf = normalizeRf((entity.properties as { rf?: RfSignalProperties } | undefined)?.rf);
  if (!rf) {
    return {
      ok: false,
      error: `SIGNAL/EW entity ${entity.id || 'unknown'} requires properties.rf.centerHz`,
    };
  }
  return { ok: true, rf };
}

export function defaultClassificationForSource(
  source: string,
  requested?: Classification | string
): Classification {
  // Open/demo sources stay UNCLASSIFIED; closed partners may request up to their key ceiling
  const openSources = new Set(['osiris', 'opensky', 'adsb', 'demo', 'public']);
  if (openSources.has(source.toLowerCase())) return Classification.UNCLASSIFIED;
  return parseClassification(requested);
}
