import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Tajawal } from "next/font/google";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { ThemedToaster } from "@/components/theme/themed-toaster";
import "./globals.css";

// Studio's two themes. Light is the default and matches :root; "Auto" in the
// account menu follows the device and lands on one of these two.
const THEMES = ["light", "dark"];

// The one UI font — Plus Jakarta Sans. Exposes `--ff-jakarta`, which
// `--font-ui` in globals.css points straight at.
const jakarta = Plus_Jakarta_Sans({
  variable: "--ff-jakarta",
  subsets: ["latin"],
  // 800 (extrabold) powers the thick WIZARD wordmark; 400–700 cover the UI.
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
  // globals.css declares its own Latin-only stand-in: next/font's would catch
  // Arabic text before Tajawal is asked.
  adjustFontFallback: false,
});

// Arabic (product names, customer cities): the glyphs Jakarta doesn't have.
const tajawal = Tajawal({
  variable: "--ff-arabic",
  subsets: ["arabic"],
  weight: ["500", "700", "800"],
  display: "swap",
  adjustFontFallback: false,
  preload: false,
});

// Pre-paint migration of stored themes from before Studio, BEFORE next-themes
// reads them: someone who picked a light tone stays light, someone who picked a
// dark one stays dark, anything unknown is dropped (→ the light default).
const themeMigrationScript = `(function(){try{var k='cw-theme',v=localStorage.getItem(k),m={frost:'light',paper:'light',sand:'light',rose:'light',midnight:'dark',contrast:'dark',slate:'dark',carbon:'dark',ocean:'dark'};if(v&&v!=='light'&&v!=='dark'&&v!=='system'){if(m[v]){localStorage.setItem(k,m[v]);}else{localStorage.removeItem(k);}}localStorage.removeItem('cw-font');}catch(e){}})();`;

/**
 * Browser-tab titles. Every page sets its own `metadata.title` (details use
 * `generateMetadata`), and this template appends the product suffix — so a tab
 * reads "Library · Wizard" or "Creative · URJ_VID_001 · Wizard". `default`
 * covers any route that sets none. NOTE: the tab ICON comes from the
 * `app/icon.png` file convention, not from `metadata.icons` — don't add an
 * `icons` key here or it will override that.
 */
export const metadata: Metadata = {
  title: { template: "%s · Wizard", default: "Wizard" },
  description: "WIZARD — creative performance management",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The font CSS-var classes go on <html> so `--ff-jakarta` / `--ff-arabic`
    // are defined where `--font-ui` (globals.css) references them.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${tajawal.variable}`}
    >
      <body className="antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeMigrationScript }} />
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          themes={THEMES}
          enableSystem
          storageKey="cw-theme"
          disableTransitionOnChange
        >
          {children}
          <ThemedToaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
