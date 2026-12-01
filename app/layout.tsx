import type { Metadata, Viewport } from "next";
import {
  Geist,
  Geist_Mono,
  Space_Grotesk,
  Syne,
  JetBrains_Mono,
  Instrument_Serif,
} from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const syne = Syne({
  variable: "--font-syne",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const viewport: Viewport = {
  themeColor: "#00030a",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Fantasy Lepidoptera — Interactive 3D WebGL Experience",
  description:
    "11-chapter interactive 3D butterfly metamorphosis experience built with React Three Fiber, custom GLSL post-processing, GSAP ScrollTrigger, and Lenis.",
  keywords: [
    "WebGL",
    "Three.js",
    "React Three Fiber",
    "GLSL",
    "Interactive 3D",
    "GSAP",
    "Lenis",
    "Creative Coding",
  ],
  authors: [{ name: "Fantasy Lepidoptera" }],
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
  openGraph: {
    title: "Fantasy Lepidoptera — Interactive 3D WebGL Experience",
    description:
      "11-chapter interactive 3D butterfly metamorphosis with custom GLSL shaders, LUT color grading, and adaptive mobile rendering.",
    type: "website",
    images: [
      {
        url: "/og-image.svg",
        width: 1200,
        height: 630,
        alt: "Fantasy Lepidoptera — Interactive 3D WebGL Experience",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Fantasy Lepidoptera — Interactive 3D WebGL Experience",
    description:
      "11-chapter interactive 3D butterfly metamorphosis with custom GLSL shaders & PostFX.",
    images: ["/og-image.svg"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} ${syne.variable} ${jetbrainsMono.variable} ${instrumentSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
