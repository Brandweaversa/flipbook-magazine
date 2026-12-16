import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Flipbook Magazine",
  description: "Read magazines with a real page-turning effect",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
