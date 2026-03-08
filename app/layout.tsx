import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Job Hunter Agent",
  description: "Autonomous job search, resume tailoring, and outreach assistant",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main className="mx-auto box-border h-screen max-w-[1800px] overflow-hidden px-3 py-4 md:px-5">{children}</main>
      </body>
    </html>
  );
}
