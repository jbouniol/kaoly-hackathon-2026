import type { Metadata, Viewport } from 'next';
import { WorkbenchProvider } from '@/client/session';
import { catalog, jobs, manifest } from '@/server/snapshot';
import { Shell } from '@/ui/shell';
import './globals.css';

const themeInitScript =
  "(function(){try{var t=localStorage.getItem('brevane:theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();";

export const metadata: Metadata = {
  title: { default: 'Brévane Simply · Field', template: '%s · Brévane Simply' },
  description: 'Work orders, schedule, and operations tracking for Brévane Froid & Cuisine.',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF7EF' },
    { media: '(prefers-color-scheme: dark)', color: '#09161D' },
  ],
};
export default function Layout({ children }: { children: React.ReactNode }) {
  const job = jobs.find((item) => item.id === 'PLAN-2026-0001') ?? jobs[0];
  const part = job.expectedPart ? catalog.parts[job.expectedPart] : undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <WorkbenchProvider initialJob={job} initialPart={part} manifest={manifest}>
          <Shell>{children}</Shell>
        </WorkbenchProvider>
      </body>
    </html>
  );
}
