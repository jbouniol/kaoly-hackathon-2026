import type { Metadata, Viewport } from 'next';
import { WorkbenchProvider } from '@/client/session';
import { catalog, jobs, manifest } from '@/server/snapshot';
import { Shell } from '@/ui/shell';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Brévane Simply · Terrain', template: '%s · Brévane Simply' },
  description: 'Bons d’intervention, planning et suivi des opérations de Brévane Froid & Cuisine.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#173B50',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  const job = jobs.find((item) => item.id === 'PLAN-2026-0001') ?? jobs[0];
  const part = job.expectedPart ? catalog.parts[job.expectedPart] : undefined;
  return (
    <html lang="fr">
      <body>
        <WorkbenchProvider initialJob={job} initialPart={part} manifest={manifest}>
          <Shell>{children}</Shell>
        </WorkbenchProvider>
      </body>
    </html>
  );
}
