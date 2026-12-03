import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Geist, Geist_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Footer } from '@/components/Footer';
import { ClusterBanner, Header } from '@/components/Header';
import { Intro } from '@/components/Intro';
import { Providers } from '@/components/Providers';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
});
const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-bricolage',
  display: 'swap',
  axes: ['opsz'],
});

const description =
  'Set a kiss at your liquidation price. Fully collateralized cover for Solana perps, quoted by competing makers, paid on a signed Pyth proof anyone can post.';

export const metadata: Metadata = {
  // Social cards need absolute URLs; a preview deployment can name itself.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://setakiss.vercel.app'),
  title: { default: 'Kiss: liquidation cover for Solana perps', template: '%s · Kiss' },
  description,
  applicationName: 'Kiss',
  openGraph: {
    type: 'website',
    siteName: 'Kiss',
    title: 'Kiss: liquidation cover for Solana perps',
    description,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kiss: liquidation cover for Solana perps',
    description,
  },
};

export const viewport: Viewport = {
  themeColor: '#0a0a0c',
  colorScheme: 'dark',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading the request makes every page render per request, so the proxy's CSP nonce applies.
  await headers();
  return (
    <html
      lang="en"
      className={`${geist.variable} ${geistMono.variable} ${bricolage.variable}`}
      data-scroll-behavior="smooth"
    >
      <body>
        <Providers>
          <Intro />
          <a className="visually-hidden" href="#main">
            Skip to content
          </a>
          <ClusterBanner />
          <Header />
          <main id="main">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
