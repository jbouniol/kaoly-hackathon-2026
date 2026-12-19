import { candidates, catalog, groups, jobs, manifest, metrics } from '@/server/snapshot';
import type { NextRequest } from 'next/server';

const pageSize = 500;
export function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const section = params.get('section');
  const offset = Number(params.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0)
    return Response.json({ error: 'Invalid offset' }, { status: 400 });
  const immutable = params.get('v') === manifest.snapshotId;
  const headers: Record<string, string> = immutable
    ? { 'Cache-Control': 'public, max-age=31536000, immutable' }
    : {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=300',
      };
  if (section === 'queue') {
    const items = candidates.slice(offset, offset + pageSize);
    return Response.json(
      {
        items,
        total: candidates.length,
        next: offset + items.length < candidates.length ? offset + items.length : null,
        snapshotId: manifest.snapshotId,
      },
      { headers },
    );
  }
  if (section === 'directory')
    return Response.json(
      { jobs, parts: Object.values(catalog.parts), snapshotId: manifest.snapshotId },
      { headers },
    );
  if (section === 'summary')
    return Response.json({ metrics, groups, snapshotId: manifest.snapshotId }, { headers });
  return Response.json({ error: 'Unknown section' }, { status: 400 });
}
