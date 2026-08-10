import { NextRequest, NextResponse } from 'next/server';

/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  POLYBOLOS SDK — Ingestion Endpoint                             ║
 * ║  Secure webhook for external platform data push                 ║
 * ║                                                                 ║
 * ║  POST /api/sdk/ingest → Accepts Polybolos-format entities       ║
 * ║  (tracks, RF/SIGINT SIGNAL detections) and merges them into     ║
 * ║  the Common Operating Picture with L1/L2 fusion.                ║
 * ║                                                                 ║
 * ║  GET  /api/sdk/ingest → Returns current SDK entity count        ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

import { correlateSurveillance } from '@/lib/sdk/correlation';
import {
  isAtOrBelow,
  parseClassification,
  resolveMaxClassificationFromEnv,
} from '@/lib/sdk/classification';
import { createIntelProducts } from '@/lib/sdk/intelProducts';
import {
  defaultClassificationForSource,
  translateRfDetection,
  validateSignalEntity,
} from '@/lib/sdk/RfSigintAdapter';
import {
  getAssociationStore,
  getEntityStore,
  getIngestLog,
  getSdkLastUpdate,
  pushIngestLog,
  touchSdkUpdate,
  upsertAssociations,
  upsertEntities,
} from '@/lib/sdk/store';
import {
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
  type PolybolosEntity,
  type RfSigintDetection,
} from '@/lib/sdk/types';

export const dynamic = 'force-dynamic';

/**
 * Auth model:
 * - SDK_INGEST_KEY — default shared key (fail-closed when unset)
 * - SDK_INGEST_SOURCES — optional JSON map:
 *   { "lattice": { "key": "...", "maxClassification": "SECRET" }, "rf-partner": { ... } }
 */
type SourcePolicy = { key: string; maxClassification: Classification };

function loadSourcePolicies(): { defaultKey: string | null; bySource: Map<string, SourcePolicy> } {
  const defaultKey = process.env.SDK_INGEST_KEY || null;
  const bySource = new Map<string, SourcePolicy>();
  const raw = process.env.SDK_INGEST_SOURCES;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, { key?: string; maxClassification?: string }>;
      for (const [name, cfg] of Object.entries(parsed)) {
        if (!cfg?.key) continue;
        bySource.set(name, {
          key: cfg.key,
          maxClassification: parseClassification(cfg.maxClassification || Classification.FOUO),
        });
      }
    } catch {
      // Ignore malformed policy JSON — fall back to default key only
    }
  }
  return { defaultKey, bySource };
}

function authorize(
  source: string,
  apiKey: string
): { ok: true; maxClassification: Classification } | { ok: false; status: number; error: string } {
  const { defaultKey, bySource } = loadSourcePolicies();
  const policy = bySource.get(source);

  if (!defaultKey && bySource.size === 0) {
    return { ok: false, status: 503, error: 'Ingest endpoint disabled — SDK_INGEST_KEY not configured' };
  }

  if (policy) {
    if (policy.key !== apiKey) {
      return { ok: false, status: 401, error: 'Invalid API key for source' };
    }
    return { ok: true, maxClassification: policy.maxClassification };
  }

  if (!defaultKey || defaultKey !== apiKey) {
    return { ok: false, status: 401, error: 'Invalid API key' };
  }

  // Default key: allow up to FOUO unless deployment ceiling is lower
  const deployMax = resolveMaxClassificationFromEnv();
  const defaultMax = isAtOrBelow(Classification.FOUO, deployMax)
    ? Classification.FOUO
    : deployMax;
  return { ok: true, maxClassification: defaultMax };
}

function parseThreat(value: unknown): ThreatLevel {
  if (typeof value === 'string' && (Object.values(ThreatLevel) as string[]).includes(value)) {
    return value as ThreatLevel;
  }
  return ThreatLevel.NONE;
}

function parseDomain(value: unknown): Domain {
  if (typeof value === 'string' && (Object.values(Domain) as string[]).includes(value)) {
    return value as Domain;
  }
  return Domain.LAND;
}

function parseEntityType(value: unknown): EntityType {
  if (typeof value === 'string' && (Object.values(EntityType) as string[]).includes(value)) {
    return value as EntityType;
  }
  return EntityType.TRACK;
}

function normalizeEntity(
  entity: Record<string, unknown>,
  source: string,
  sourceMaxClass: Classification
): { entity?: PolybolosEntity; error?: string } {
  if (!entity.id || typeof entity.position !== 'object' || entity.position === null) {
    return { error: `Entity missing required fields (id, position): ${entity.id || 'unknown'}` };
  }
  const position = entity.position as { lat?: number; lng?: number; alt?: number; heading?: number; speed?: number };
  if (typeof position.lat !== 'number' || typeof position.lng !== 'number') {
    return { error: `Entity missing position.lat/lng: ${entity.id}` };
  }

  const domain = parseDomain(entity.domain);
  const entityType = parseEntityType(entity.entityType);

  // RF shortcut: if payload looks like RfSigintDetection, prefer adapter
  const props = (entity.properties as Record<string, unknown> | undefined) || {};
  if (
    (entityType === EntityType.SIGNAL || domain === Domain.EW || props.rf) &&
    props.rf
  ) {
    const detection: RfSigintDetection = {
      id: String(entity.id),
      name: typeof entity.name === 'string' ? entity.name : undefined,
      position: { lat: position.lat, lng: position.lng, alt: position.alt },
      rf: props.rf as RfSigintDetection['rf'],
      timestamp: typeof entity.timestamp === 'string' ? entity.timestamp : undefined,
      classification: entity.classification as string | undefined,
      threat: entity.threat as string | undefined,
      confidence: typeof entity.confidence === 'number' ? entity.confidence : undefined,
      linkedTrackId: typeof props.linkedTrackId === 'string' ? props.linkedTrackId : undefined,
      properties: props,
    };
    const { entity: rfEntity, error } = translateRfDetection(detection, source);
    if (!rfEntity) return { error: error || 'RF translation failed' };

    if (!isAtOrBelow(rfEntity.classification, sourceMaxClass)) {
      return {
        error: `Classification ${rfEntity.classification} exceeds source ceiling ${sourceMaxClass} for ${entity.id}`,
      };
    }
    return { entity: rfEntity };
  }

  const requestedClass = defaultClassificationForSource(
    source,
    entity.classification as string | undefined
  );
  if (!isAtOrBelow(requestedClass, sourceMaxClass)) {
    return {
      error: `Classification ${requestedClass} exceeds source ceiling ${sourceMaxClass} for ${entity.id}`,
    };
  }

  const candidate: Partial<PolybolosEntity> = {
    id: String(entity.id),
    domain,
    entityType,
    properties: props,
  };
  const rfCheck = validateSignalEntity(candidate);
  if (!rfCheck.ok) return { error: rfCheck.error };

  const normalized: PolybolosEntity = {
    id: `ext-${source}-${entity.id}`,
    name: (typeof entity.name === 'string' && entity.name) || `ENTITY-${entity.id}`,
    domain,
    entityType,
    position: {
      lat: position.lat,
      lng: position.lng,
      alt: position.alt,
      heading: position.heading,
      speed: position.speed,
    },
    threat: parseThreat(entity.threat),
    classification: requestedClass,
    source: {
      provider: source,
      feed: 'ingest-api',
      originalId: String(entity.id),
      confidence: typeof entity.confidence === 'number' ? entity.confidence : 0.8,
    },
    timestamp: (typeof entity.timestamp === 'string' && entity.timestamp) || new Date().toISOString(),
    properties: props,
    display: (entity.display as PolybolosEntity['display']) || {
      color: domain === Domain.EW ? '#D500F9' : '#D4AF37',
      icon: domain === Domain.EW ? 'dot-ew' : 'dot-gold',
      layerType: 'circle',
      glow: domain === Domain.EW,
      scale: 1.0,
    },
  };

  return { entity: normalized };
}

function runStoreFusion(): number {
  const store = getEntityStore();
  const all = Array.from(store.values());
  const { entities, links, hypotheses } = correlateSurveillance(all, {
    maxDistanceM: 50_000,
    fuseConfidence: 0.45,
  });

  upsertEntities(entities);
  upsertEntities(hypotheses);

  const deployMax = resolveMaxClassificationFromEnv();
  const intel = createIntelProducts(
    hypotheses.filter((h) => isAtOrBelow(h.classification, deployMax))
  );
  upsertEntities(intel);
  upsertAssociations(links);

  return links.length;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.source || !body.apiKey || !Array.isArray(body.entities)) {
      return NextResponse.json({
        accepted: 0,
        rejected: 0,
        errors: ['Invalid payload structure. Required: { source, apiKey, entities[] }'],
        timestamp: new Date().toISOString(),
      }, { status: 400 });
    }

    const auth = authorize(String(body.source), String(body.apiKey));
    if (!auth.ok) {
      return NextResponse.json({
        accepted: 0,
        rejected: 0,
        errors: [auth.error],
        timestamp: new Date().toISOString(),
      }, { status: auth.status });
    }

    let accepted = 0;
    let rejected = 0;
    const errors: string[] = [];
    const acceptedEntities: PolybolosEntity[] = [];

    // Optional top-level RF detections array (closed SIGINT bus)
    if (Array.isArray(body.rfDetections)) {
      for (const d of body.rfDetections as RfSigintDetection[]) {
        const { entity, error } = translateRfDetection(d, String(body.source));
        if (!entity) {
          rejected++;
          if (error) errors.push(error);
          continue;
        }
        if (!isAtOrBelow(entity.classification, auth.maxClassification)) {
          rejected++;
          errors.push(`RF detection ${d.id} exceeds source classification ceiling`);
          continue;
        }
        acceptedEntities.push(entity);
        accepted++;
      }
    }

    for (const entity of body.entities) {
      const result = normalizeEntity(entity, String(body.source), auth.maxClassification);
      if (!result.entity) {
        rejected++;
        if (result.error) errors.push(result.error);
        continue;
      }
      acceptedEntities.push(result.entity);
      accepted++;
    }

    if (acceptedEntities.length) {
      upsertEntities(acceptedEntities);
    }

    const associationsCreated = acceptedEntities.length ? runStoreFusion() : 0;
    touchSdkUpdate();

    pushIngestLog({
      source: String(body.source),
      count: accepted,
      associationsCreated,
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({
      accepted,
      rejected,
      associationsCreated,
      errors: errors.slice(0, 10),
      timestamp: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({
      accepted: 0,
      rejected: 0,
      errors: [`Server error: ${e instanceof Error ? e.message : 'Unknown'}`],
      timestamp: new Date().toISOString(),
    }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    sdk: 'polybolos',
    version: '1.1.0',
    entityCount: getEntityStore().size,
    associationCount: getAssociationStore().size,
    recentIngestions: getIngestLog().slice(-10),
    lastUpdate: getSdkLastUpdate(),
    maxClassification: resolveMaxClassificationFromEnv(),
    timestamp: new Date().toISOString(),
  });
}
