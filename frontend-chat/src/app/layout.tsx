import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "./globals.css";
import { FeedbackProvider } from "@/components/feedback-provider";
import { AdminAccessProvider } from "@/components/admin-access-provider";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import { AnalyticsProvider } from "@/components/analytics/analytics-provider";
import { analyticsConfig } from "@/lib/analytics/config";

export const metadata: Metadata = {
  title: {
    default: "Na Regua · Agenda e gestão de barbearias",
    template: "%s · Na Regua",
  },
  description: "Agendamento online e gestão da rotina da sua barbearia.",
  applicationName: "Na Regua",
  appleWebApp: { capable: true, title: "Na Regua", statusBarStyle: "default" },
  // Declaring `icons` replaces the file-based default, so the tab icon is listed explicitly.
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  robots: { index: false, follow: false },
  // Lets Meta confirm we own the domain; it is a public code, not a secret.
  ...(analyticsConfig.metaDomainVerification && {
    other: { "facebook-domain-verification": analyticsConfig.metaDomainVerification },
  }),
};
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f4f2" },
    { media: "(prefers-color-scheme: dark)", color: "#121415" },
  ],
};
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Nonces must belong to this request, never to cached/prerendered HTML.
  await connection();
  return (
    <html lang="pt-BR">
      <body>
        <PwaProvider>
          <FeedbackProvider>
            <AdminAccessProvider>{children}</AdminAccessProvider>
          </FeedbackProvider>
          <AnalyticsProvider />
        </PwaProvider>
      </body>
    </html>
  );
}
