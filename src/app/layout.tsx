import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'CADDY — AI-Powered Engineering Ecosystem',
  description: 'Your smart digital coworker for engineering design.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-caddy-black text-caddy-bone antialiased">
        <nav className="fixed top-0 left-0 right-0 z-50 glass">
          <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between">
            <a href="/" className="flex items-center gap-2.5 group">
              <div className="w-7 h-7 bg-caddy-wine rounded-md flex items-center justify-center group-hover:bg-caddy-wine-bright transition-colors">
                <span className="text-caddy-bone font-bold text-xs mono">C</span>
              </div>
              <span className="mono text-sm font-semibold tracking-wider">CADDY</span>
            </a>
            <div className="hidden md:flex items-center gap-6 mono text-xs text-caddy-light">
              <a href="/cad" className="hover:text-caddy-bone transition">CAD</a>
              <a href="/research" className="hover:text-caddy-bone transition">Research</a>
              <a href="/projects" className="hover:text-caddy-bone transition">Projects</a>
              <a href="/collaborate" className="hover:text-caddy-bone transition">Collaborate</a>
              <a href="/os" className="hover:text-caddy-bone transition">Caddy OS</a>
            </div>
            <div className="flex items-center gap-3">
              <a href="/login" className="mono text-xs text-caddy-light hover:text-caddy-bone transition">Sign in</a>
              <a href="/signup" className="mono text-xs bg-caddy-wine text-caddy-bone px-4 py-2 rounded-md font-medium hover:bg-caddy-wine-bright transition">
                Get Started
              </a>
            </div>
          </div>
        </nav>
        <main className="pt-14">{children}</main>
      </body>
    </html>
  )
}
