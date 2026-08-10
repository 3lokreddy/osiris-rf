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
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  POLYBOLOS SDK — SSE Stream Endpoint                            ║
 * ║  Server-Sent Events for real-time entity streaming              ║
 * ║                                                                 ║
 * ║  GET /api/sdk/stream → Opens an SSE connection that pushes      ║
 * ║  normalized Polybolos entities + association links.             ║
 * ║  Classification filter: SDK_MAX_CLASSIFICATION (default UNCLASS)║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

export const dynamic = 'force-dynamic';

export async function GET() {
  const encoder = new TextEncoder();
  const maxClass = resolveMaxClassificationFromEnv();

  const stream = new ReadableStream({
    start(controller) {
      const statusEvent = {
        type: 'status',
        timestamp: new Date().toISOString(),
        payload: {
          connected: true,
          entityCount: filterByMaxClassification(
            Array.from(getEntityStore().values()),
            maxClass
          ).length,
          associationCount: getAssociationStore().size,
          feedCount: 10,
          latticeStatus: 'disconnected',
          lastUpdate: new Date().toISOString(),
          uptime: Date.now() - getSdkLastUpdate(),
          maxClassification: maxClass,
        },
      };
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(statusEvent)}\n\n`));

      const heartbeat = setInterval(() => {
        try {
          const hb = {
            type: 'heartbeat',
            timestamp: new Date().toISOString(),
            payload: {
              entityCount: getEntityStore().size,
              associationCount: getAssociationStore().size,
            },
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(hb)}\n\n`));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15000);

      let lastSentVersion = 0;
      const entityPush = setInterval(() => {
        try {
          const lastUpdate = getSdkLastUpdate();
          if (lastUpdate > lastSentVersion) {
            lastSentVersion = lastUpdate;
            const entities = filterByMaxClassification(
              Array.from(getEntityStore().values()),
              maxClass
            ).slice(0, 500);

            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: 'entity_update',
                  timestamp: new Date().toISOString(),
                  payload: entities,
                })}\n\n`
              )
            );

            const associations = Array.from(getAssociationStore().values()).slice(0, 300);
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: 'association_update',
                  timestamp: new Date().toISOString(),
                  payload: associations,
                })}\n\n`
              )
            );
          }
        } catch {
          clearInterval(entityPush);
          clearInterval(heartbeat);
        }
      }, 5000);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
