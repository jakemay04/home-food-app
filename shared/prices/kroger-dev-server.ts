/**
 * Local stand-in for Kroger sign-in and cart adds. No real Kroger account.
 * Sign-in is not checked. Do not expose this beyond your machine.
 *
 *   echo setup > /tmp/kroger-dev-mode   # missing-secrets response
 *   echo ready > /tmp/kroger-dev-mode   # mocked token and cart
 *   node --experimental-strip-types shared/prices/kroger-dev-server.ts
 *
 * Point the app at it with EXPO_PUBLIC_KROGER_CONNECT_URL=http://127.0.0.1:8791/functions/v1/kroger-connect
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { acceptedRedirectUri } from './krogerCart.ts';
import { handleKrogerConnectRequest, memoryKrogerStore } from './krogerConnect.ts';

const port = Number(process.env.PORT ?? 8791);
const host = '127.0.0.1';
const store = memoryKrogerStore();
const LOCAL_USER = 'local-preview';

function mode(): 'setup' | 'ready' {
  try {
    const text = readFileSync('/tmp/kroger-dev-mode', 'utf8').trim();
    if (text === 'setup' || text === 'ready') return text;
  } catch {
    /* use the environment */
  }
  return process.env.KROGER_DEV_MODE === 'setup' ? 'setup' : 'ready';
}

function source(): Record<string, string | undefined> {
  if (mode() === 'setup') return {};
  return {
    KROGER_CLIENT_ID: 'dev-client',
    KROGER_CLIENT_SECRET: 'dev-secret',
    KROGER_API_BASE: `http://${host}:${port}/kroger/v1`,
  };
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function mockKroger(url: URL, init: RequestInit | undefined): Response {
  if (url.pathname.endsWith('/connect/oauth2/token')) {
    const header = new Headers(init?.headers).get('authorization') ?? '';
    if (!header.startsWith('Basic ')) return Response.json({ error: 'invalid_client' }, { status: 401 });
    return Response.json({
      access_token: 'dev-access',
      refresh_token: 'dev-refresh',
      expires_in: 1800,
      token_type: 'bearer',
      scope: 'cart.basic:write',
    });
  }
  if (url.pathname.endsWith('/cart/add')) {
    const header = new Headers(init?.headers).get('authorization') ?? '';
    if (!header.startsWith('Bearer ')) return Response.json({ error: 'invalid_token' }, { status: 401 });
    const payload = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { items?: { upc?: string }[] };
    const upc = payload.items?.[0]?.upc ?? '';
    if (upc === '0001111085107') {
      return Response.json({ errors: { code: 'CART-400', reason: 'Product not found' } }, { status: 400 });
    }
    return new Response(null, { status: 204 });
  }
  return Response.json({ error: 'not found' }, { status: 404 });
}

const fetchImpl: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.pathname.startsWith('/kroger/')) return mockKroger(url, init);
  return fetch(input, init);
};

function authorizePage(search: string): Response {
  const params = new URLSearchParams(search);
  const redirect = acceptedRedirectUri(params.get('redirect_uri') ?? '');
  const state = params.get('state') ?? '';
  if (!redirect || !/^[A-Za-z0-9_-]{43,128}$/.test(state)) {
    return new Response('This local sign-in link is missing a return address.', {
      status: 400,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  const approve = `${redirect}?code=dev-auth-code&state=${encodeURIComponent(state)}`;
  const html = `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Local Kroger sign-in</title>
</head>
<body style="font-family: sans-serif; margin: 0; padding: 24px; background: #f4f5ef; color: #183b2c;">
  <p style="font-size: 12px; letter-spacing: 1px;">LOCAL STAND-IN</p>
  <h1 style="font-size: 28px;">Approve cart access</h1>
  <p style="font-size: 16px; line-height: 1.4;">This is not kroger.com. It stands in for the Kroger sign-in page so the app can practice the redirect.</p>
  <a href="${approve}" style="display: block; background: #2f6b4f; color: white; text-decoration: none; text-align: center; border-radius: 12px; padding: 14px 18px; font-weight: 700;">Approve cart access</a>
</body>
</html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${host}:${port}`);
    if (request.method === 'GET' && url.pathname.endsWith('/connect/oauth2/authorize')) {
      const page = authorizePage(url.search);
      response.statusCode = page.status;
      page.headers.forEach((value, key) => response.setHeader(key, value));
      response.end(Buffer.from(await page.arrayBuffer()));
      return;
    }
    const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request);
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers.set(key, value);
    }
    const incoming = new Request(`http://${host}:${port}${request.url ?? '/'}`, {
      method: request.method,
      headers,
      body,
    });
    const outgoing = await handleKrogerConnectRequest(incoming, source(), {
      store,
      userId: LOCAL_USER,
      fetch: fetchImpl,
    });
    response.statusCode = outgoing.status;
    outgoing.headers.forEach((value, key) => response.setHeader(key, value));
    response.end(Buffer.from(await outgoing.arrayBuffer()));
  } catch (error) {
    response.statusCode = 500;
    response.end(error instanceof Error ? error.message : 'Kroger stand-in failed');
  }
});

server.listen(port, host, () => {
  console.log(`Local Kroger connect at http://${host}:${port}/functions/v1/kroger-connect`);
  console.log('Sign-in is not checked. Keep this on localhost.');
});
