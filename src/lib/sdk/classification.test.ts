import { describe, it, expect } from 'vitest';
import {
  classificationRank,
  filterByMaxClassification,
  isAtOrBelow,
  maxClassification,
  parseClassification,
} from './classification';
import { Classification } from './types';

describe('classification helpers', () => {
  it('parses known values and defaults unknown to UNCLASSIFIED', () => {
    expect(parseClassification('secret')).toBe(Classification.SECRET);
    expect(parseClassification('FOUO')).toBe(Classification.FOUO);
    expect(parseClassification('nope')).toBe(Classification.UNCLASSIFIED);
  });

  it('ranks and selects max classification monotonically', () => {
    expect(classificationRank(Classification.SECRET)).toBeGreaterThan(
      classificationRank(Classification.FOUO)
    );
    expect(
      maxClassification(Classification.UNCLASSIFIED, Classification.SECRET, Classification.FOUO)
    ).toBe(Classification.SECRET);
  });

  it('filters entities above the deployment ceiling', () => {
    const entities = [
      { id: 'a', classification: Classification.UNCLASSIFIED },
      { id: 'b', classification: Classification.FOUO },
      { id: 'c', classification: Classification.SECRET },
    ];
    const visible = filterByMaxClassification(entities, Classification.FOUO);
    expect(visible.map((e) => e.id)).toEqual(['a', 'b']);
    expect(isAtOrBelow(Classification.SECRET, Classification.UNCLASSIFIED)).toBe(false);
  });
});
