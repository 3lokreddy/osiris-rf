/**
 * Shared in-memory COP store for Polybolos ingest + SSE stream.
 */

import type { AssociationLink, PolybolosEntity } from './types';

export interface SdkIngestLogEntry {
  source: string;
  count: number;
  timestamp: string;
  associationsCreated?: number;
}

type SdkGlobal = typeof globalThis & {
  sdkEntityStore?: Map<string, PolybolosEntity>;
  sdkAssociationStore?: Map<string, AssociationLink>;
  sdkLastUpdate?: number;
  sdkIngestLog?: SdkIngestLogEntry[];
};

function g(): SdkGlobal {
  return globalThis as SdkGlobal;
}

export function getEntityStore(): Map<string, PolybolosEntity> {
  const store = g();
  if (!store.sdkEntityStore) store.sdkEntityStore = new Map();
  return store.sdkEntityStore;
}

export function getAssociationStore(): Map<string, AssociationLink> {
  const store = g();
  if (!store.sdkAssociationStore) store.sdkAssociationStore = new Map();
  return store.sdkAssociationStore;
}

export function getIngestLog(): SdkIngestLogEntry[] {
  const store = g();
  if (!store.sdkIngestLog) store.sdkIngestLog = [];
  return store.sdkIngestLog;
}

export function touchSdkUpdate(): void {
  g().sdkLastUpdate = Date.now();
}

export function getSdkLastUpdate(): number {
  const store = g();
  if (!store.sdkLastUpdate) store.sdkLastUpdate = Date.now();
  return store.sdkLastUpdate;
}

export function upsertEntities(entities: PolybolosEntity[]): void {
  const map = getEntityStore();
  for (const e of entities) map.set(e.id, e);
  touchSdkUpdate();
}

export function upsertAssociations(links: AssociationLink[]): void {
  const map = getAssociationStore();
  for (const l of links) map.set(l.id, l);
  touchSdkUpdate();
}

export function pushIngestLog(entry: SdkIngestLogEntry): void {
  const log = getIngestLog();
  log.push(entry);
  if (log.length > 100) {
    log.splice(0, log.length - 100);
  }
}
