import type { Metadata } from "next";
import "./globals.css";
import "./noc.css";

export const metadata: Metadata = {
  title: "NetPulse Lite — Network monitoring",
  description: "HTTP, TCP, DNS and ICMP availability monitoring with incident tracking.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
