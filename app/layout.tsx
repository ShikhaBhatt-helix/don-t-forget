import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import BottomNav from "@/components/BottomNav";
import InstallBanner from "@/components/InstallBanner";

export const metadata: Metadata = {
  title: "Don't Forget",
  description: "Share a WhatsApp message or voice note and get a task with a reminder.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "Don't Forget", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#8a4b22",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Script id="df-install-capture" strategy="beforeInteractive">
          {`window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__dfInstall=e;window.dispatchEvent(new Event("df-install-ready"));});`}
        </Script>
        <main className="wrap">
          <InstallBanner />
          {children}
        </main>
        <BottomNav />
      </body>
    </html>
  );
}
