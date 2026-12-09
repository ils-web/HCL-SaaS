import { NextResponse } from 'next/server';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

function sanitizeId(val: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return SAFE_ID_REGEX.test(trimmed) ? trimmed : null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const app = searchParams.get('app') === 'inspector' ? 'inspector' : 'worker';
  const tenantId = sanitizeId(searchParams.get('tenantId'));
  const workerId = sanitizeId(searchParams.get('workerId'));

  if (app === 'inspector') {
    const startUrl = tenantId
      ? `/inspector.html?tenantId=${encodeURIComponent(tenantId)}`
      : '/inspector.html';

    return new NextResponse(
      JSON.stringify({
        name: 'HCL Inspector',
        short_name: 'Inspector',
        start_url: startUrl,
        scope: '/',
        display: 'standalone',
        background_color: '#f3f4f6',
        theme_color: '#4f46e5',
        orientation: 'portrait',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const query = new URLSearchParams();
  if (tenantId) query.set('tenantId', tenantId);
  if (workerId) query.set('workerId', workerId);
  const qs = query.toString();
  const startUrl = qs ? `/worker.html?${qs}` : '/worker.html';

  return new NextResponse(
    JSON.stringify({
      name: 'HCL Worker App',
      short_name: 'WorkerApp',
      start_url: startUrl,
      scope: '/',
      display: 'standalone',
      background_color: '#eef2f6',
      theme_color: '#4f46e5',
      orientation: 'portrait',
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
        },
      ],
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
