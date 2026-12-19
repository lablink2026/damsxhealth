import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Navbar } from '../shared/components/Navbar';
import { Footer } from '../shared/components/Footer';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1
};

export const metadata: Metadata = {
  title: 'DamsX: Find a Licensed lab — Book your Tests, Get results online.',
  description: 'Connect with licensed diagnostic laboratories, compare transparent test pricing, power end-to-end laboratory operations, and verify authentic diagnostic reports online.'
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning className="light" data-theme="light">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var t = localStorage.getItem('lablink-theme');
                  if (!t) t = 'light';
                  document.documentElement.setAttribute('data-theme', t);
                  if (t === 'dark') {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch (e) {
                  document.documentElement.setAttribute('data-theme', 'light');
                  document.documentElement.classList.remove('dark');
                }
              })();
            `
          }}
        />
      </head>
      <body className="min-h-screen bg-[var(--bg)] text-[var(--text)] antialiased flex flex-col transition-colors duration-200 bg-dot-grid relative overflow-x-clip">
        {/* Soft radial glows clamped cleanly inside viewport */}
        <div className="fixed inset-x-0 top-0 h-[550px] flex justify-center pointer-events-none -z-10 overflow-hidden">
          <div className="w-full max-w-[1000px] h-full ambient-glow" />
        </div>
        <div className="fixed inset-x-0 bottom-0 h-[450px] flex justify-center pointer-events-none -z-10 overflow-hidden">
          <div className="w-full max-w-[800px] h-full ambient-glow-bottom" />
        </div>

        <Navbar />
        <main className="flex-1 w-full min-w-0">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
