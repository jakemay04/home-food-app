/**
 * Local-only price lookup. No sign-in check. Do not expose this beyond your machine.
 *
 *   node --experimental-strip-types shared/prices/dev-server.ts
 *
 * Then point the app at it with EXPO_PUBLIC_PRICE_LOOKUP_URL=http://127.0.0.1:8787
 * Normal use should call the lookup-barcode Edge Function instead.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { handleLookupRequest } from './handler.ts';

const port = Number(process.env.PORT ?? 8787);
const host = '127.0.0.1';

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

const server = createServer(async (request, response) => {
  await serve(request, response);
});

async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request);
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers.set(key, value);
    }
    const incoming = new Request(`http://${host}${request.url ?? '/'}`, {
      method: request.method,
      headers,
      body,
    });
    const outgoing = await handleLookupRequest(incoming, process.env, {
      authorize: async () => true,
    });
    response.statusCode = outgoing.status;
    outgoing.headers.forEach((value, key) => response.setHeader(key, value));
    response.end(Buffer.from(await outgoing.arrayBuffer()));
  } catch (error) {
    response.statusCode = 500;
    response.end(error instanceof Error ? error.message : 'Lookup failed');
  }
}

server.listen(port, host, () => {
  console.log(`Local price lookup at http://${host}:${port}`);
  console.log('Sign-in is not checked. Keep this on localhost.');
});
