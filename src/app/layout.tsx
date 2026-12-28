import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { connection } from "next/server";
import { AppProviders } from "@/components/AppProviders";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "100 800",
  style: "normal",
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://searchengine.bpsppu.com"),
  title: "Allstats Desk | Pencari Data Statistik Resmi Indonesia",
  description:
    "Asisten pencarian, analisis tabel, grafik tren, publikasi, dan Berita Resmi Statistik (BRS) Badan Pusat Statistik.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    title: "Allstats Desk | Pencari Data Statistik Resmi Indonesia",
    description:
      "Cari tabel interaktif, grafik tren, infografis, publikasi PDF, dan Berita Resmi Statistik resmi Badan Pusat Statistik.",
    type: "website",
    locale: "id_ID",
    images: [
      {
        url: "/assets/og-allstats-desk.png",
        width: 1200,
        height: 630,
        alt: "Allstats Desk, Pencarian Data Statistik Resmi Indonesia",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Allstats Desk | Pencari Data Statistik Resmi Indonesia",
    description:
      "Cari tabel interaktif, grafik tren, infografis, publikasi PDF, dan Berita Resmi Statistik resmi Badan Pusat Statistik.",
    images: ["/assets/og-allstats-desk.png"],
  },
};

const themeInitScript = `
(function() {
  try {
    var root = document.documentElement;
    var host = window.location.hostname;
    var isShared = host === 'bpsppu.com' || host.slice(-11) === '.bpsppu.com';
    function writeCookie(t) {
      var parts = ['bpsppu_theme=' + t, 'Path=/', 'Max-Age=31536000', 'SameSite=Lax'];
      if (isShared) parts.push('Domain=.bpsppu.com');
      if (window.location.protocol === 'https:') parts.push('Secure');
      document.cookie = parts.join('; ');
    }
    var params = new URLSearchParams(window.location.search);
    var urlTheme = params.get('theme');
    var cookieMatch = document.cookie.match(/(?:^|;\\s*)bpsppu_theme=(dark|light)(?:;|$)/);
    var cookieTheme = cookieMatch ? cookieMatch[1] : null;
    var stored = localStorage.getItem('bps-theme');
    var resolved = 'light';
    if (urlTheme === 'dark' || urlTheme === 'light') {
      resolved = urlTheme;
      localStorage.setItem('bps-theme', urlTheme);
      writeCookie(urlTheme);
    } else if (cookieTheme === 'dark' || cookieTheme === 'light') {
      resolved = cookieTheme;
    } else if (stored === 'dark' || stored === 'light') {
      resolved = stored;
    }
    if (resolved === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  } catch (e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="id"
      data-theme="light"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeInitScript }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] antialiased selection:bg-[#0093dd]/20 selection:text-[#002b6a] dark:selection:bg-[#eb891b]/30 dark:selection:text-white"
      >
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
