/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  POLYBOLOS SDK — Client Controller                              ║
 * ║  Unified Intelligence Fusion Engine                             ║
 * ║                                                                 ║
 * ║  Subscribes to OSIRIS feeds + external providers (Lattice),     ║
 * ║  normalizes all data into PolybolosEntity[], and emits a        ║
 * ║  fused Common Operating Picture stream.                         ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

import { correlateSurveillance } from './correlation';
import { filterByMaxClassification } from './classification';
import { createIntelProducts } from './intelProducts';
import { LatticeAdapter } from './LatticeAdapter';
import { RfSigintAdapter } from './RfSigintAdapter';
import {
  type AssociationLink,
  type PolybolosEntity,
  type PolybolosClientConfig,
  type SDKStatus,
  type RfSigintDetection,
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
} from './types';

// ── OSIRIS Feed → Entity Translators ───────────────────────────────

function translateFlights(flights: any[], subtype: string): PolybolosEntity[] {
  if (!flights?.length) return [];
  const colorMap: Record<string, string> = {
    commercial: '#00E5FF', private: '#00E676', jets: '#FF69B4', military: '#FF3D3D',
  };
  const threatMap: Record<string, ThreatLevel> = {
    commercial: ThreatLevel.NONE, private: ThreatLevel.NONE,
    jets: ThreatLevel.LOW, military: ThreatLevel.ELEVATED,
  };
  return flights.map((f: any) => ({
    id: `osiris-air-${f.icao24 || f.callsign || Math.random().toString(36).slice(2)}`,
    name: f.callsign?.trim() || 'UNKNOWN',
    domain: Domain.AIR,
    entityType: EntityType.TRACK,
    position: { lat: f.lat, lng: f.lng, alt: f.alt, heading: f.heading, speed: f.speed_knots },
    threat: threatMap[subtype] || ThreatLevel.NONE,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: `flights-${subtype}`, originalId: f.icao24, confidence: 0.9 },
    timestamp: new Date().toISOString(),
    properties: { model: f.model, registration: f.registration, icao24: f.icao24, subtype },
    display: { color: colorMap[subtype] || '#00E5FF', icon: `plane-${subtype === 'military' ? 'red' : 'cyan'}`, layerType: 'symbol' as const },
  }));
}

function translateMaritime(ships: any[]): PolybolosEntity[] {
  if (!ships?.length) return [];
  return ships.map((s: any) => ({
    id: `osiris-sea-${s.mmsi || s.id || Math.random().toString(36).slice(2)}`,
    name: s.name || `MMSI-${s.mmsi}`,
    domain: Domain.SEA,
    entityType: EntityType.TRACK,
    position: { lat: s.lat, lng: s.lng, heading: s.heading, speed: s.speed },
    threat: s.type === 'military' ? ThreatLevel.ELEVATED : ThreatLevel.NONE,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'maritime-ais', originalId: s.mmsi?.toString(), confidence: 0.85 },
    timestamp: new Date().toISOString(),
    properties: { type: s.type, destination: s.destination, flag: s.flag, mmsi: s.mmsi },
    display: {
      color: s.type === 'military' ? '#FF1744' : s.type === 'tanker' ? '#FF9500' : '#00BCD4',
      icon: 'dot-orange', layerType: 'circle' as const,
    },
  }));
}

function translateEarthquakes(events: any[]): PolybolosEntity[] {
  if (!events?.length) return [];
  return events.map((eq: any) => ({
    id: `osiris-event-eq-${eq.id || Math.random().toString(36).slice(2)}`,
    name: `M${eq.magnitude} ${eq.place || 'Earthquake'}`,
    domain: Domain.LAND,
    entityType: EntityType.EVENT,
    position: { lat: eq.lat, lng: eq.lng },
    threat: eq.magnitude >= 6 ? ThreatLevel.CRITICAL : eq.magnitude >= 5 ? ThreatLevel.HIGH : eq.magnitude >= 4 ? ThreatLevel.ELEVATED : ThreatLevel.LOW,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'usgs-earthquakes', originalId: eq.id, confidence: 0.99 },
    timestamp: new Date().toISOString(),
    properties: { magnitude: eq.magnitude, depth: eq.depth, place: eq.place },
    display: { color: eq.magnitude >= 6 ? '#FF1744' : '#FF9500', icon: 'dot-red', layerType: 'circle' as const, glow: eq.magnitude >= 5 },
  }));
}

function translateSatellites(sats: any[]): PolybolosEntity[] {
  if (!sats?.length) return [];
  return sats.map((s: any) => ({
    id: `osiris-space-${s.noradId || Math.random().toString(36).slice(2)}`,
    name: s.name || 'UNKNOWN SAT',
    domain: Domain.SPACE,
    entityType: EntityType.TRACK,
    position: { lat: s.lat, lng: s.lng, alt: s.alt ? s.alt * 1000 : undefined },
    threat: ThreatLevel.NONE,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'satnogs', originalId: s.noradId?.toString(), confidence: 0.95 },
    timestamp: new Date().toISOString(),
    properties: { mission: s.mission, noradId: s.noradId, color: s.color },
    display: { color: s.color || '#D4AF37', icon: 'dot-gold', layerType: 'circle' as const },
  }));
}

function translateFires(fires: any[]): PolybolosEntity[] {
  if (!fires?.length) return [];
  return fires.map((f: any, i: number) => ({
    id: `osiris-event-fire-${i}`,
    name: 'Active Fire',
    domain: Domain.LAND,
    entityType: EntityType.EVENT,
    position: { lat: f.lat, lng: f.lng },
    threat: ThreatLevel.ELEVATED,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'nasa-firms', confidence: 0.9 },
    timestamp: new Date().toISOString(),
    properties: { brightness: f.brightness },
    display: { color: '#FF6B00', icon: 'dot-fire', layerType: 'circle' as const },
  }));
}

function translateCCTV(cameras: any[]): PolybolosEntity[] {
  if (!cameras?.length) return [];
  return cameras.map((c: any) => ({
    id: `osiris-sensor-cctv-${c.id || Math.random().toString(36).slice(2)}`,
    name: c.name || 'Camera',
    domain: Domain.LAND,
    entityType: EntityType.SENSOR,
    position: { lat: c.lat, lng: c.lng },
    threat: ThreatLevel.NONE,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'cctv-network', originalId: c.id, confidence: 1.0 },
    timestamp: new Date().toISOString(),
    properties: { city: c.city, country: c.country, source: c.source, feed_url: c.feed_url, stream_url: c.stream_url },
    display: { color: '#39FF14', icon: 'dot-cctv', layerType: 'circle' as const },
  }));
}

function translateRadiation(stations: any[]): PolybolosEntity[] {
  if (!stations?.length) return [];
  return stations.map((r: any) => ({
    id: `osiris-sensor-rad-${r.name || Math.random().toString(36).slice(2)}`,
    name: r.name || 'Radiation Monitor',
    domain: Domain.LAND,
    entityType: EntityType.SENSOR,
    position: { lat: r.lat, lng: r.lng },
    threat: r.status === 'DANGER' ? ThreatLevel.CRITICAL : r.status === 'WARNING' ? ThreatLevel.HIGH : ThreatLevel.LOW,
    classification: Classification.UNCLASSIFIED,
    source: { provider: 'osiris', feed: 'radiation-network', confidence: 0.95 },
    timestamp: new Date().toISOString(),
    properties: { reading: r.reading, status: r.status, network: r.network, city: r.city, country: r.country },
    display: {
      color: r.status === 'DANGER' ? '#FF1744' : r.status === 'WARNING' ? '#FF9500' : '#AB47BC',
      icon: 'dot-red', layerType: 'circle' as const, glow: r.status === 'DANGER',
    },
  }));
}

/**
 * Open-source GPS jamming heuristic (ADS-B nac_p) → EW SIGNAL entities.
 * GPS L1 center ≈ 1575.42 MHz — metadata only, not IQ.
 */
export function translateGpsJamming(zones: any[]): PolybolosEntity[] {
  if (!zones?.length) return [];
  return zones.map((z: any, i: number) => {
    const severity = String(z.severity || 'elevated').toLowerCase();
    const threat =
      severity === 'critical' || severity === 'high'
        ? ThreatLevel.HIGH
        : severity === 'low'
          ? ThreatLevel.LOW
          : ThreatLevel.ELEVATED;
    const idBase = z.id || z.callsign || `${z.lat?.toFixed?.(3)}-${z.lng?.toFixed?.(3)}-${i}`;
    return {
      id: `osiris-ew-gpsjam-${idBase}`,
      name: z.callsign ? `GPS JAM · ${String(z.callsign).trim()}` : 'GPS JAMMING',
      domain: Domain.EW,
      entityType: EntityType.SIGNAL,
      position: { lat: z.lat, lng: z.lng },
      threat,
      classification: Classification.UNCLASSIFIED,
      source: {
        provider: 'osiris',
        feed: 'adsb-gps-jamming',
        originalId: String(idBase),
        confidence: typeof z.nac_p === 'number' ? Math.max(0.4, 1 - z.nac_p / 11) : 0.7,
      },
      timestamp: z.timestamp || new Date().toISOString(),
      properties: {
        rf: {
          centerHz: 1_575_420_000,
          bandwidthHz: 2_000_000,
          modulation: 'unknown',
          emitterClass: 'jammer',
          snrDb: typeof z.nac_p === 'number' ? -z.nac_p : undefined,
        },
        nac_p: z.nac_p,
        severity,
        callsign: z.callsign,
      },
      display: {
        color: '#D32F2F',
        icon: 'dot-ew',
        layerType: 'circle' as const,
        glow: true,
        scale: threat === ThreatLevel.HIGH ? 1.4 : 1.15,
      },
    };
  });
}

/**
 * Generic open RF detection list → SIGNAL entities (KiwiSDR / occupancy proxies).
 */
export function translateSignals(detections: any[]): PolybolosEntity[] {
  if (!detections?.length) return [];
  return detections.flatMap((d: any, i: number) => {
    const centerHz = Number(d.centerHz ?? d.frequencyHz ?? d.freq_hz);
    if (!Number.isFinite(centerHz) || centerHz <= 0) return [];
    if (typeof d.lat !== 'number' || typeof d.lng !== 'number') return [];
    const emitterClass = d.emitterClass || d.class || 'unknown';
    return [{
      id: `osiris-ew-sig-${d.id || i}`,
      name: d.name || `RF ${String(emitterClass).toUpperCase()}`,
      domain: Domain.EW,
      entityType: EntityType.SIGNAL,
      position: { lat: d.lat, lng: d.lng, alt: d.alt },
      threat: d.threat === 'CRITICAL' ? ThreatLevel.CRITICAL
        : d.threat === 'HIGH' ? ThreatLevel.HIGH
          : d.threat === 'LOW' ? ThreatLevel.LOW
            : ThreatLevel.ELEVATED,
      classification: Classification.UNCLASSIFIED,
      source: {
        provider: 'osiris',
        feed: d.feed || 'open-rf',
        originalId: d.id?.toString(),
        confidence: typeof d.confidence === 'number' ? d.confidence : 0.65,
      },
      timestamp: d.timestamp || new Date().toISOString(),
      properties: {
        rf: {
          centerHz,
          bandwidthHz: d.bandwidthHz,
          modulation: d.modulation || 'unknown',
          powerDbm: d.powerDbm,
          snrDb: d.snrDb,
          bearingDeg: d.bearingDeg,
          dfQuality: d.dfQuality,
          emitterClass,
        },
        observationWindow: d.observationWindow,
      },
      display: {
        color: emitterClass === 'jammer' ? '#FF1744' : '#D500F9',
        icon: 'dot-ew',
        layerType: 'circle' as const,
        glow: emitterClass === 'jammer',
        scale: 1.1,
      },
    }];
  });
}

// ── Main Client ────────────────────────────────────────────────────

export class PolybolosClient {
  private config: PolybolosClientConfig;
  private latticeAdapter: LatticeAdapter | null = null;
  private rfAdapter: RfSigintAdapter;
  private entityStore: Map<string, PolybolosEntity> = new Map();
  private associationStore: Map<string, AssociationLink> = new Map();
  private startTime: number = Date.now();
  private updateInterval: ReturnType<typeof setInterval> | null = null;
  private sseConnection: EventSource | null = null;
  private maxClassification: Classification;

  constructor(config: PolybolosClientConfig) {
    this.config = config;
    this.maxClassification = config.maxClassification || Classification.UNCLASSIFIED;
    this.rfAdapter = new RfSigintAdapter('partner-rf');

    if (config.lattice) {
      this.latticeAdapter = new LatticeAdapter(config.lattice);
    }
  }

  /** Initialize the SDK and connect all feeds */
  async initialize(): Promise<void> {
    if (this.latticeAdapter) {
      await this.latticeAdapter.connect();
    }
    this.connectSSE();
    this.config.onStatusChange?.(this.getStatus());
  }

  private connectSSE(): void {
    if (typeof EventSource === 'undefined') return;

    try {
      this.sseConnection = new EventSource(
        `${this.config.osirisBaseUrl}/api/sdk/stream`
      );

      this.sseConnection.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'entity_update' && Array.isArray(data.payload)) {
            for (const entity of data.payload) {
              this.entityStore.set(entity.id, entity);
            }
            this.runFusion();
          }
          if (data.type === 'association_update' && Array.isArray(data.payload)) {
            for (const link of data.payload as AssociationLink[]) {
              this.associationStore.set(link.id, link);
            }
            this.config.onAssociationUpdate?.(this.getAssociations());
          }
        } catch {
          // Skip malformed events
        }
      };

      this.sseConnection.onerror = () => {
        // SSE failed, connection will auto-retry
      };
    } catch {
      // EventSource not available or connection failed
    }
  }

  /**
   * Ingest raw OSIRIS data and translate it into Polybolos entities.
   * Runs L1/L2 fusion after open-source normalization.
   */
  ingestOsirisData(data: Record<string, any>): void {
    const entities: PolybolosEntity[] = [];

    entities.push(...translateFlights(data.commercial_flights, 'commercial'));
    entities.push(...translateFlights(data.private_flights, 'private'));
    entities.push(...translateFlights(data.private_jets, 'jets'));
    entities.push(...translateFlights(data.military_flights, 'military'));
    entities.push(...translateMaritime(data.maritime_ships || []));
    entities.push(...translateSatellites(data.satellites || []));
    entities.push(...translateEarthquakes(data.earthquakes || []));
    entities.push(...translateFires(data.fires || []));
    entities.push(...translateCCTV(data.cameras || []));
    entities.push(...translateRadiation(data.radiation || []));

    // EW open path
    entities.push(...translateGpsJamming(data.gps_jamming || []));
    entities.push(...translateSignals(data.rf_signals || data.signals || []));

    for (const entity of entities) {
      this.entityStore.set(entity.id, entity);
    }

    if (this.latticeAdapter) {
      for (const entity of this.latticeAdapter.getEntities()) {
        this.entityStore.set(entity.id, entity);
      }
    }

    for (const entity of this.rfAdapter.getEntities()) {
      this.entityStore.set(entity.id, entity);
    }

    this.runFusion();
  }

  /** Push closed-source RF/SIGINT detections into the client COP. */
  ingestRfDetections(detections: RfSigintDetection[]): PolybolosEntity[] {
    const { accepted } = this.rfAdapter.ingest(detections);
    for (const e of accepted) this.entityStore.set(e.id, e);
    this.runFusion();
    return accepted;
  }

  /** L1 associate + L2 correlate + L3 intel product stubs. */
  private runFusion(): void {
    const all = Array.from(this.entityStore.values());
    const { entities, links, hypotheses } = correlateSurveillance(all, {
      maxDistanceM: 50_000,
      fuseConfidence: 0.45,
    });

    for (const e of entities) this.entityStore.set(e.id, e);
    for (const h of hypotheses) this.entityStore.set(h.id, h);

    const intel = createIntelProducts(
      filterByMaxClassification(hypotheses, this.maxClassification)
    );
    for (const p of intel) this.entityStore.set(p.id, p);

    this.associationStore.clear();
    for (const l of links) this.associationStore.set(l.id, l);

    this.emitUpdate();
  }

  getEntities(domain?: Domain): PolybolosEntity[] {
    const all = filterByMaxClassification(
      Array.from(this.entityStore.values()),
      this.maxClassification
    );
    if (domain) return all.filter((e) => e.domain === domain);
    return all;
  }

  getAssociations(): AssociationLink[] {
    return Array.from(this.associationStore.values());
  }

  getSignals(): PolybolosEntity[] {
    return this.getEntities().filter((e) => e.entityType === EntityType.SIGNAL);
  }

  getEntityCountByDomain(): Record<Domain, number> {
    const counts = {} as Record<Domain, number>;
    for (const d of Object.values(Domain)) counts[d] = 0;
    for (const entity of this.getEntities()) {
      counts[entity.domain] = (counts[entity.domain] || 0) + 1;
    }
    return counts;
  }

  getThreats(minLevel: ThreatLevel = ThreatLevel.ELEVATED): PolybolosEntity[] {
    const levels = [ThreatLevel.NONE, ThreatLevel.LOW, ThreatLevel.ELEVATED, ThreatLevel.HIGH, ThreatLevel.CRITICAL];
    const minIndex = levels.indexOf(minLevel);
    return this.getEntities().filter((e) => levels.indexOf(e.threat) >= minIndex);
  }

  getStatus(): SDKStatus {
    return {
      connected: true,
      feedCount: this.getActiveFeedCount(),
      entityCount: this.getEntities().length,
      associationCount: this.associationStore.size,
      latticeStatus: this.latticeAdapter?.getStatus() || 'disconnected',
      lastUpdate: new Date().toISOString(),
      uptime: Date.now() - this.startTime,
    };
  }

  /** Association links as GeoJSON LineStrings for MapLibre sdk-links. */
  associationsToGeoJSON(): GeoJSON.FeatureCollection {
    const byId = new Map(this.getEntities().map((e) => [e.id, e]));
    const features: GeoJSON.Feature[] = [];

    for (const link of this.getAssociations()) {
      const from = byId.get(link.fromId);
      const to = byId.get(link.toId);
      if (!from || !to) continue;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [from.position.lng, from.position.lat],
            [to.position.lng, to.position.lat],
          ],
        },
        properties: {
          id: link.id,
          domain: link.domain || Domain.EW,
          kind: link.kind,
          confidence: link.confidence,
          color: '#D500F9',
          fromName: from.name,
          toName: to.name,
          rationale: link.rationale,
        },
      });
    }

    return { type: 'FeatureCollection', features };
  }

  toGeoJSON(domain?: Domain): GeoJSON.FeatureCollection {
    const entities = this.getEntities(domain);
    return {
      type: 'FeatureCollection',
      features: entities.map((e) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [e.position.lng, e.position.lat],
        },
        properties: {
          id: e.id,
          name: e.name,
          domain: e.domain,
          entityType: e.entityType,
          threat: e.threat,
          classification: e.classification,
          color: e.display.color,
          icon: e.display.icon,
          heading: e.position.heading || 0,
          alt: e.position.alt,
          speed: e.position.speed,
          glow: e.display.glow || false,
          scale: e.display.scale || 1.0,
          source: e.source.provider,
          ...e.properties,
        },
      })),
    };
  }

  destroy(): void {
    if (this.updateInterval) clearInterval(this.updateInterval);
    if (this.sseConnection) this.sseConnection.close();
    if (this.latticeAdapter) this.latticeAdapter.disconnect();
    this.rfAdapter.clear();
    this.entityStore.clear();
    this.associationStore.clear();
  }

  private emitUpdate(): void {
    const entities = this.getEntities();
    this.config.onEntityUpdate?.(entities);
    this.config.onAssociationUpdate?.(this.getAssociations());
    this.config.onStatusChange?.(this.getStatus());
  }

  private getActiveFeedCount(): number {
    const feeds = new Set<string>();
    for (const e of this.entityStore.values()) {
      feeds.add(`${e.source.provider}:${e.source.feed}`);
    }
    return feeds.size;
  }
}
