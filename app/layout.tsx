import type { Metadata, Viewport } from "next";
import "./globals.css";
import BottomNav from "@/components/BottomNav";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";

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
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Catch the browser's install event early so the Install button never misses it. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__dfInstall=e;});",
          }}
        />
      </head>
      <body>
        <ServiceWorkerRegister />
        <main className="wrap">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
