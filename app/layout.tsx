import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "nftoken · login-url utility",
  description:
    "Exchange a Netflix session cookie for device login URLs (HP, PC/Laptop, TV). Paste NetflixId, generate, choose your device.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
