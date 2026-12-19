import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Management',
};

export default function DirectionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
