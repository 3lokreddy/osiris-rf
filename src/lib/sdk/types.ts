/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  POLYBOLOS SDK — Core Type System                               ║
 * ║  Standardized Entity Model for Multi-Domain Intelligence        ║
 * ║                                                                 ║
 * ║  Built on OSIRIS by Souleimen Mrad                              ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

// ── Domain Classification ──────────────────────────────────────────

export enum Domain {
  AIR       = 'AIR',
  SEA       = 'SEA',
  LAND      = 'LAND',
  SPACE     = 'SPACE',
  CYBER     = 'CYBER',
  EW        = 'EW',        // Electronic Warfare (GPS jamming, SIGINT)
  SUBSURFACE = 'SUBSURFACE',
}

export enum EntityType {
  TRACK       = 'TRACK',       // Moving entity (aircraft, ship, satellite)
  FACILITY    = 'FACILITY',    // Static installation (port, base, reactor)
  EVENT       = 'EVENT',       // Temporal occurrence (earthquake, fire, conflict)
  SENSOR      = 'SENSOR',      // Data collection point (CCTV, radiation monitor)
  SIGNAL      = 'SIGNAL',      // Electronic emission (GPS jam, radar)
  INTEL       = 'INTEL',       // Intelligence product (news, GDELT, CVE)
}

export enum ThreatLevel {
  NONE      = 'NONE',
  LOW       = 'LOW',
  ELEVATED  = 'ELEVATED',
  HIGH      = 'HIGH',
  CRITICAL  = 'CRITICAL',
}

export enum Classification {
  UNCLASSIFIED = 'UNCLASSIFIED',
  FOUO         = 'FOUO',
  CONFIDENTIAL = 'CONFIDENTIAL',
  SECRET       = 'SECRET',
}

/** RF modulation vocabulary for SIGNAL entities (detection metadata only). */
export type RfModulation = 'AM' | 'FM' | 'PSK' | 'FHSS' | 'unknown';

/** Coarse emitter taxonomy for COP rendering — not intercept content. */
export type RfEmitterClass =
  | 'radar'
  | 'comms'
  | 'jammer'
  | 'ais'
  | 'adsb'
  | 'unknown';

/**
 * RF detection metadata carried on EntityType.SIGNAL properties.rf
 * No raw IQ / COMINT content — geolocation, DF, and spectrum summary only.
 */
export interface RfSignalProperties {
  centerHz: number;
  bandwidthHz?: number;
  modulation?: RfModulation | string;
  powerDbm?: number;
  snrDb?: number;
  bearingDeg?: number;
  dfQuality?: number;
  emitterClass?: RfEmitterClass | string;
}

export interface ObservationWindow {
  start: string;
  end: string;
}

/** Association edge between two COP entities (L1 fusion). */
export type AssociationKind =
  | 'signal-track'
  | 'signal-sensor'
  | 'signal-signal'
  | 'track-sensor'
  | 'fused-hypothesis';

export interface AssociationLink {
  id: string;
  fromId: string;
  toId: string;
  kind: AssociationKind;
  /** 0.0–1.0 association confidence */
  confidence: number;
  /** Distance used for the gate (meters) */
  distanceM?: number;
  /** ISO timestamps of contributing observations */
  timestamp: string;
  /** Optional map domain hint for mesh styling */
  domain?: Domain;
  /** Human-readable rationale */
  rationale?: string;
}

/** Provenance chain for EntityType.INTEL products. */
export interface IntelProvenance {
  derivedFrom: string[];
  associationIds?: string[];
  summary?: string;
  confidence?: number;
}

// ── Core Entity Interface ──────────────────────────────────────────

export interface PolybolosEntity {
  /** Globally unique entity identifier */
  id: string;
  /** Human-readable name or callsign */
  name: string;
  /** Primary domain classification */
  domain: Domain;
  /** Entity type classification */
  entityType: EntityType;
  /** Geographic position (WGS84) */
  position: {
    lat: number;
    lng: number;
    alt?: number;        // meters above sea level
    heading?: number;    // degrees true
    speed?: number;      // knots
  };
  /** Threat assessment */
  threat: ThreatLevel;
  /** Data classification */
  classification: Classification;
  /** Source attribution */
  source: EntitySource;
  /** ISO 8601 timestamp of last observation */
  timestamp: string;
  /** Extended properties (domain-specific) */
  properties: Record<string, unknown> & {
    rf?: RfSignalProperties;
    observationWindow?: ObservationWindow;
    associations?: AssociationLink[];
    provenance?: IntelProvenance;
  };
  /** Visual rendering hints */
  display: EntityDisplay;
}

export interface EntitySource {
  /** Source system identifier */
  provider: string;
  /** Feed or sensor name */
  feed: string;
  /** Original provider entity ID */
  originalId?: string;
  /** Confidence score 0.0–1.0 */
  confidence: number;
}

export interface EntityDisplay {
  /** Primary color (hex) */
  color: string;
  /** Icon identifier */
  icon: string;
  /** MapLibre layer type hint */
  layerType: 'circle' | 'symbol' | 'line';
  /** Glow/pulse effect */
  glow?: boolean;
  /** Size multiplier */
  scale?: number;
}

// ── Lattice Integration Types ──────────────────────────────────────

export interface LatticeConfig {
  /** Lattice endpoint URL */
  endpoint: string;
  /** Authentication token */
  token: string;
  /** Subscription filter */
  entityFilter?: LatticeEntityFilter;
  /** Connection status callback */
  onStatusChange?: (status: LatticeConnectionStatus) => void;
}

export interface LatticeEntityFilter {
  domains?: Domain[];
  entityTypes?: EntityType[];
  boundingBox?: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
}

export type LatticeConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'authenticated'
  | 'streaming'
  | 'error';

// ── SDK Client Types ───────────────────────────────────────────────

export interface PolybolosClientConfig {
  /** Base URL for OSIRIS API endpoints */
  osirisBaseUrl: string;
  /** Optional Lattice configuration */
  lattice?: LatticeConfig;
  /** Max classification visible on public COP (default UNCLASSIFIED) */
  maxClassification?: Classification;
  /** Entity update callback */
  onEntityUpdate?: (entities: PolybolosEntity[]) => void;
  /** Association link update callback */
  onAssociationUpdate?: (links: AssociationLink[]) => void;
  /** Connection status callback */
  onStatusChange?: (status: SDKStatus) => void;
}

export interface SDKStatus {
  connected: boolean;
  feedCount: number;
  entityCount: number;
  associationCount?: number;
  latticeStatus: LatticeConnectionStatus;
  lastUpdate: string;
  uptime: number;
}

// ── Stream Event Types ─────────────────────────────────────────────

export type StreamEventType =
  | 'entity_update'
  | 'entity_remove'
  | 'association_update'
  | 'status'
  | 'heartbeat'
  | 'alert';

export interface StreamEvent {
  type: StreamEventType;
  timestamp: string;
  payload: PolybolosEntity[] | AssociationLink[] | SDKStatus | { id: string }[];
}

// ── Ingestion Types (External Push) ────────────────────────────────

export interface IngestPayload {
  /** Source system identifier */
  source: string;
  /** Authentication key */
  apiKey: string;
  /** Entities to ingest */
  entities: Partial<PolybolosEntity>[];
}

export interface IngestResult {
  accepted: number;
  rejected: number;
  errors: string[];
  associationsCreated?: number;
  timestamp: string;
}

/** Closed-source RF/SIGINT detection push format (partner JSON). */
export interface RfSigintDetection {
  id: string;
  name?: string;
  position: {
    lat: number;
    lng: number;
    alt?: number;
  };
  rf: RfSignalProperties;
  timestamp?: string;
  classification?: Classification | string;
  threat?: ThreatLevel | string;
  confidence?: number;
  /** Optional linked track / sensor id from partner COP */
  linkedTrackId?: string;
  observationWindow?: ObservationWindow;
  properties?: Record<string, unknown>;
}
