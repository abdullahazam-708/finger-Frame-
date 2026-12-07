import "./globals.css";

export const metadata = {
  title: "Finger Frame — AR Gesture Viewport",
  description:
    "Finger Frame — Browser-based augmented reality hand-gesture framing and real-time visual effects studio built with React and Next.js.",
  icons: {
    icon: "/icons/logo.svg",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
