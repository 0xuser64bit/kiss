// A strict Content-Security-Policy with a fresh nonce per request (ADR 0011; Next.js CSP guide).
// Scripts run only with the nonce; the page may connect only to itself, the program's cluster and
// the makers. Nothing can frame it.
import { type NextRequest, NextResponse } from 'next/server';

function origins(): string[] {
  const rpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || 'https://api.devnet.solana.com';
  const makers = (process.env.NEXT_PUBLIC_MAKER_URLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const out = new Set<string>();
  for (const url of [rpc, ...makers]) {
    try {
      const u = new URL(url);
      out.add(u.origin);
      if (url === rpc) out.add(`${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}`);
      // web3.js subscribes on the RPC port + 1 when the URL names a port (local validators).
      if (url === rpc && u.port)
        out.add(`${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.hostname}:${Number(u.port) + 1}`);
    } catch {
      // An invalid URL simply isn't allowed.
    }
  }
  return [...out];
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // The dev server injects <style> elements without a nonce; production styles are files.
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    // Style attributes (a bar's width) cannot run script; <style> elements still need the nonce.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${origins().join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
