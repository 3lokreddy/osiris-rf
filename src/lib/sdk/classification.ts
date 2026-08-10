/**
 * Classification helpers for open/closed multi-source fusion.
 * Classification is monotonic: fused products take max(inputs).
 */

import { Classification } from './types';

const RANK: Record<Classification, number> = {
  [Classification.UNCLASSIFIED]: 0,
  [Classification.FOUO]: 1,
  [Classification.CONFIDENTIAL]: 2,
  [Classification.SECRET]: 3,
};

export function classificationRank(c: Classification | string | undefined): number {
  if (!c) return RANK[Classification.UNCLASSIFIED];
  const key = String(c).toUpperCase() as Classification;
  return RANK[key] ?? RANK[Classification.UNCLASSIFIED];
}

export function parseClassification(value: unknown): Classification {
  if (typeof value !== 'string') return Classification.UNCLASSIFIED;
  const key = value.toUpperCase() as Classification;
  return RANK[key] !== undefined ? key : Classification.UNCLASSIFIED;
}

/** Highest classification among a set (monotonic fusion rule). */
export function maxClassification(
  ...values: Array<Classification | string | undefined>
): Classification {
  let best = Classification.UNCLASSIFIED;
  let bestRank = 0;
  for (const v of values) {
    const parsed = parseClassification(v);
    const r = classificationRank(parsed);
    if (r > bestRank) {
      best = parsed;
      bestRank = r;
    }
  }
  return best;
}

/** True when entity classification is at or below the deployment ceiling. */
export function isAtOrBelow(
  entityClass: Classification | string | undefined,
  maxAllowed: Classification | string | undefined
): boolean {
  return classificationRank(entityClass) <= classificationRank(maxAllowed);
}

/** Filter COP entities for public MapLibre / SSE export. */
export function filterByMaxClassification<T extends { classification?: Classification | string }>(
  entities: T[],
  maxAllowed: Classification | string = Classification.UNCLASSIFIED
): T[] {
  return entities.filter((e) => isAtOrBelow(e.classification, maxAllowed));
}

/** Resolve deployment ceiling from env (default UNCLASSIFIED for public COP). */
export function resolveMaxClassificationFromEnv(
  envValue: string | undefined = process.env.SDK_MAX_CLASSIFICATION
): Classification {
  return parseClassification(envValue || Classification.UNCLASSIFIED);
}
