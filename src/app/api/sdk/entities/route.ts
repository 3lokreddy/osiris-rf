import {
  filterByMaxClassification,
  resolveMaxClassificationFromEnv,
} from '@/lib/sdk/classification';
import {
  getAssociationStore,
  getEntityStore,
  getSdkLastUpdate,
} from '@/lib/sdk/store';

/**
 * GET /api/sdk/entities — classification-filtered COP snapshot for the map / walkthrough.
 */

export const dynamic = 'force-dynamic';

export async function GET() {
  const maxClass = resolveMaxClassificationFromEnv();
  const entities = filterByMaxClassification(
    Array.from(getEntityStore().values()),
    maxClass
  );
  const associations = Array.from(getAssociationStore().values());

  return Response.json({
    sdk: 'polybolos',
    maxClassification: maxClass,
    entityCount: entities.length,
    associationCount: associations.length,
    lastUpdate: getSdkLastUpdate(),
    entities,
    associations,
    timestamp: new Date().toISOString(),
  });
}
