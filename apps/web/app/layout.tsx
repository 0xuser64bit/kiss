import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Header } from '@/components/Header';
import { Providers } from '@/components/Providers';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'Kiss: liquidation cover for Solana perps', template: '%s · Kiss' },
  description:
    'Set a kiss at your liquidation price. Fully collateralized cover that pays if Pyth touches your trigger, quoted by competing makers, proven by anyone.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0e0f11' },
    { media: '(prefers-color-scheme: light)', color: '#f6f5f2' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, so the proxy's CSP nonce applies.
  await headers();
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body>
        <Providers>
          <a className="visually-hidden" href="#main">
            Skip to content
          </a>
          <Header />
          <main id="main">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
