import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cartograph — repository map",
  description: "See how the files in a codebase connect.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{const t=localStorage.getItem('cartograph-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}" }} />
      </head>
      <body>
        <ClerkProvider signInFallbackRedirectUrl="/" signUpFallbackRedirectUrl="/">
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
