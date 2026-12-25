import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/familjen-grotesk/index.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Lead Finder',
  description: 'Discover companies and find the right people to contact in a private local workspace.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  icons: { icon: '/mark.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
