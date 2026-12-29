interface PagesFunctionEnv {
  API_ORIGIN?: string;
}

interface PagesContext {
  request: Request;
  env: PagesFunctionEnv;
}

const forwardedHeaders = [
  'accept',
  'accept-language',
  'access-control-request-headers',
  'access-control-request-method',
  'authorization',
  'content-encoding',
  'content-type',
  'cookie',
  'if-match',
  'if-modified-since',
  'if-none-match',
  'origin',
  'user-agent',
  'x-request-id',
];

const hopByHopHeaders = [
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function parseApiOrigin(value: string | undefined): URL | null {
  if (!value || !/^https:\/\/[^\s\\/?#@*%]+\/?$/i.test(value)) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function connectionHeaders(headers: Headers): string[] {
  return (headers.get('connection') ?? '')
    .toLowerCase()
    .split(',')
    .map((name) => name.trim());
}

function apiPath(pathname: string): boolean {
  return pathname.startsWith('/api/') && !/\/\/|%2f|%5c|%2e|%25|%00/i.test(pathname);
}

function errorResponse(message: string, status: number): Response {
  return Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function copyResponse(upstream: Response, target: URL, frontend: URL): Response {
  const response = new Response(upstream.body, upstream);
  const headers = response.headers;
  for (const name of [...hopByHopHeaders, ...connectionHeaders(upstream.headers)]) {
    if (name) headers.delete(name);
  }

  const source: Headers & { getAll?(name: string): string[] } = upstream.headers;
  const cookies = source.getSetCookie?.() ?? source.getAll?.('Set-Cookie');
  if (cookies?.length && !connectionHeaders(source).includes('set-cookie')) {
    headers.delete('Set-Cookie');
    for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  }

  const location = headers.get('Location');
  if (location) {
    const redirect = new URL(location, target);
    if (redirect.origin === target.origin) {
      const { pathname, search, hash } = redirect;
      headers.set('Location', `${frontend.origin}${pathname}${search}${hash}`);
    } else if (redirect.protocol !== 'https:' && redirect.protocol !== 'http:') {
      headers.delete('Location');
    }
  }
  return response;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request } = context;
  const url = new URL(request.url);
  const origin = parseApiOrigin(context.env.API_ORIGIN);
  if (!origin || origin.origin === url.origin) {
    return errorResponse('API proxy chưa được cấu hình hợp lệ.', 500);
  }
  if (!apiPath(url.pathname)) {
    return errorResponse('Đường dẫn API không hợp lệ.', 404);
  }
  const target = new URL(origin);
  target.pathname = url.pathname;
  target.search = url.search;
  const headers = new Headers();
  const connection = connectionHeaders(request.headers);
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value && !connection.includes(name)) headers.set(name, value);
  }
  const init: RequestInit & {
    duplex?: 'half';
    cf: { cacheTtl: number; cacheEverything: boolean };
  } = {
    method: request.method,
    headers,
    redirect: 'manual',
    cf: { cacheTtl: 0, cacheEverything: false },
  };
  if (request.body && request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half';
  }
  try {
    return copyResponse(await fetch(target, init), target, url);
  } catch {
    return errorResponse('Không thể kết nối tới máy chủ API.', 502);
  }
}
