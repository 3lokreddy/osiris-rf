/**
 * L3 intelligence product helpers — wrap fused hypotheses as INTEL entities.
 */

import { maxClassification } from './classification';
import {
  type AssociationLink,
  type IntelProvenance,
  type PolybolosEntity,
  Classification,
  Domain,
  EntityType,
  ThreatLevel,
} from './types';

export interface IntelProductInput {
  hypothesis: PolybolosEntity;
  summary: string;
  confidence?: number;
  associationIds?: string[];
}

/**
 * Create an INTEL entity from an L2 EW hypothesis with provenance chain.
 * Classification = max(inputs) — never lower than contributing evidence.
 */
export function createIntelProduct(input: IntelProductInput): PolybolosEntity {
  const { hypothesis, summary } = input;
  const provenance: IntelProvenance = {
    derivedFrom:
      (hypothesis.properties?.provenance as IntelProvenance | undefined)?.derivedFrom ||
      [hypothesis.id],
    associationIds:
      input.associationIds ||
      (hypothesis.properties?.provenance as IntelProvenance | undefined)?.associationIds,
    summary,
    confidence: input.confidence ?? hypothesis.source.confidence,
  };

  const classification = maxClassification(
    hypothesis.classification,
    Classification.UNCLASSIFIED
  );

  return {
    id: `intel-${hypothesis.id}`,
    name: summary.slice(0, 96) || hypothesis.name,
    domain: Domain.EW,
    entityType: EntityType.INTEL,
    position: { ...hypothesis.position },
    threat: hypothesis.threat,
    classification,
    source: {
      provider: 'polybolos-fusion',
      feed: 'l3-intel',
      originalId: hypothesis.id,
      confidence: provenance.confidence ?? 0.7,
    },
    timestamp: new Date().toISOString(),
    properties: {
      provenance,
      rf: hypothesis.properties?.rf,
      associations: hypothesis.properties?.associations as AssociationLink[] | undefined,
      bluf: summary,
    },
    display: {
      color: hypothesis.threat === ThreatLevel.CRITICAL ? '#FF1744' : '#CE93D8',
      icon: 'dot-intel',
      layerType: 'symbol',
      glow: true,
      scale: 1.25,
    },
  };
}

/** Batch-convert L2 hypotheses into INTEL products. */
export function createIntelProducts(hypotheses: PolybolosEntity[]): PolybolosEntity[] {
  return hypotheses.map((h) => {
    const summary =
      (h.properties?.provenance as IntelProvenance | undefined)?.summary ||
      `Fused EW assessment: ${h.name}`;
    return createIntelProduct({ hypothesis: h, summary });
  });
}
