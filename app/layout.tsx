import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';

import './globals.css';

// Inter throughout; JetBrains Mono for anything the machine produced — repo names, ports, paths,
// branch names, session names, uptimes, counts. See design.md § Type.
const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });
const jetbrainsMono = JetBrains_Mono({ variable: '--font-jetbrains-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'oparna',
  description: 'A cockpit for the portfolio.',
};

export const viewport: Viewport = {
  // Mobile-first: the phone layout is the design target, desktop is the widened version.
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0E1317',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-bg font-sans text-text">{children}</body>
    </html>
  );
}
