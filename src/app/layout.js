import "./globals.css";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: "Finger Frame — AR Gesture Viewport",
  description:
    "Finger Frame — Browser-based augmented reality hand-gesture framing and real-time visual effects studio built with React and Next.js.",
  icons: {
    icon: "/icons/logo.svg",
  },
  openGraph: {
    title: "Finger Frame — AR Gesture Viewport",
    description:
      "Create a floating AR window between your hands, lock it with an air-pinch, apply 12 real-time visual effects, and record WebM videos.",
    images: ["/images/finger-frame-banner.svg"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Finger Frame — AR Gesture Viewport",
    description:
      "Real-time AR hand-gesture framing and 12-effect Canvas 2D studio built with React, Next.js, WebRTC, and MediaPipe.",
    images: ["/images/finger-frame-banner.svg"],
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
