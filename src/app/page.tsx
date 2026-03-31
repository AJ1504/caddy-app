'use client'
import { useState } from 'react'

const pillars = [
  { num: '01', name: 'AI CAD', desc: 'Text/image → parametric 3D model (STEP/STL)', icon: '⚙️', href: '/cad', color: 'from-caddy-wine/15' },
  { num: '02', name: 'Research', desc: 'Visual boards. AI pulls papers, patents, datasheets', icon: '📋', href: '/research', color: 'from-blue-500/10' },
  { num: '03', name: 'Projects', desc: 'BOM tracking, milestones, version control', icon: '📊', href: '/projects', color: 'from-emerald-500/10' },
  { num: '04', name: 'Collaborate', desc: 'Real-time team editing, comments, reviews', icon: '👥', href: '/collaborate', color: 'from-purple-500/10' },
  { num: '05', name: 'Caddy OS', desc: 'AI voice co-pilot. Scheduling via Claude API', icon: '🎙️', href: '/os', color: 'from-amber-500/10' },
]

export default function Home() {
  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)

  return (
    <div className="relative">
      {/* Orbs */}
      <div className="orb orb-wine w-[500px] h-[500px] top-[-100px] right-[-100px] animate-float" />
      <div className="orb orb-blue w-[400px] h-[400px] bottom-[200px] left-[-100px] animate-float" style={{ animationDelay: '2s' }} />

      {/* HERO */}
      <section className="relative min-h-screen flex items-center justify-center px-6">
        <div className="max-w-5xl mx-auto text-center">
          <div className="animate-fade-up initial-hidden d-200 mb-6">
            <div className="inline-flex items-center gap-2 mono text-[10px] text-caddy-light/50 tracking-wider">
              <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse-slow" />
              <span>AI ENGINE v2.4</span>
              <span className="text-caddy-wine/50">|</span>
              <span>SYSTEM ONLINE</span>
            </div>
          </div>

          <h1 className="animate-fade-up initial-hidden d-300 text-5xl md:text-7xl font-bold tracking-tight mb-6 leading-[1.1]">
            Your smart digital<br />
            <span className="text-wine-gradient">coworker</span> for<br />
            engineering design
          </h1>

          <p className="animate-fade-up initial-hidden d-400 mono text-sm text-caddy-light max-w-lg mx-auto mb-10 leading-relaxed">
            CADDY is to engineering what GitHub is to software development.<br />
            Go from concept to manufactured part, with AI at every stage.
          </p>

          {/* Quick CAD input */}
          <div className="animate-fade-up initial-hidden d-500 max-w-2xl mx-auto mb-12">
            <div className="terminal rounded-xl overflow-hidden">
              <div className="terminal-header">
                <div className="terminal-dot bg-red-500" />
                <div className="terminal-dot bg-yellow-500" />
                <div className="terminal-dot bg-green-500" />
                <span className="mono text-[10px] text-caddy-light ml-2">caddy — quick generate</span>
              </div>
              <div className="p-5 flex gap-3">
                <input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="flex-1 bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none placeholder:text-caddy-light/30"
                  placeholder='Describe a part... "L-bracket, 50x50x5mm, 6mm holes"'
                  onKeyDown={(e) => e.key === 'Enter' && (window.location.href = `/cad?prompt=${encodeURIComponent(prompt)}`)}
                />
                <a href={`/cad?prompt=${encodeURIComponent(prompt)}`}
                  className="bg-caddy-wine text-caddy-bone px-6 py-3 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition btn-press whitespace-nowrap">
                  Generate →
                </a>
              </div>
            </div>
          </div>

          <div className="animate-fade-up initial-hidden d-600 flex flex-col sm:flex-row gap-4 justify-center">
            <a href="/cad" className="bg-caddy-wine text-caddy-bone px-8 py-3.5 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition-all animate-glow btn-press">
              Open CAD Studio →
            </a>
            <a href="/projects" className="border border-caddy-gray text-caddy-bone px-8 py-3.5 rounded-lg mono text-sm hover:border-caddy-wine/50 transition btn-press">
              View Projects
            </a>
          </div>
        </div>
      </section>

      {/* FIVE PILLARS */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-3">THE ECOSYSTEM</span>
            <h2 className="text-4xl md:text-5xl font-bold">Five Pillars. One Platform.</h2>
            <p className="mono text-sm text-caddy-light mt-3">Each is a standalone product. Together they form the complete engineering ecosystem.</p>
          </div>

          <div className="grid md:grid-cols-5 gap-4">
            {pillars.map((p) => (
              <a key={p.num} href={p.href} className="card-hover glass-wine rounded-xl p-5 group">
                <div className="flex items-center justify-between mb-3">
                  <span className="mono text-[10px] text-caddy-wine/40">{p.num}</span>
                  <span className="text-2xl">{p.icon}</span>
                </div>
                <h3 className="font-semibold mb-1 group-hover:text-caddy-wine-bright transition">{p.name}</h3>
                <p className="text-xs text-caddy-light leading-relaxed">{p.desc}</p>
                <div className="mt-3 mono text-[10px] text-caddy-wine/60 group-hover:text-caddy-wine transition">Open →</div>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* CAD GENERATION DEEP DIVE */}
      <section className="py-24 px-6 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-caddy-wine/[0.03] via-transparent to-transparent" />
        <div className="max-w-6xl mx-auto relative z-10">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-3">PILLAR 01</span>
              <h2 className="text-4xl font-bold mb-4">From text to CAD<br /><span className="text-wine-gradient">in seconds</span></h2>
              <p className="text-caddy-light leading-relaxed mb-6 text-sm">
                Type a description or upload an image. CADDY extracts engineering parameters 
                using GPT-4o, generates parametric code with CadQuery, and exports STEP/STL files.
              </p>
              <div className="space-y-3 mono text-xs">
                {[
                  'Text-to-CAD — natural language to STEP/STL',
                  'Image-to-CAD — GPT-4o Vision parameter extraction',
                  '10+ part types — blocks, cylinders, gears, brackets, shafts',
                  'Real-time 3D preview with Three.js viewer',
                  'Download STEP files for CAD software import',
                ].map((f, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="text-green-400">✓</span>
                    <span className="text-caddy-light">{f}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Code preview */}
            <div className="terminal rounded-xl overflow-hidden">
              <div className="terminal-header">
                <div className="terminal-dot bg-red-500" />
                <div className="terminal-dot bg-yellow-500" />
                <div className="terminal-dot bg-green-500" />
                <span className="mono text-[10px] text-caddy-light ml-2">generated_model.py</span>
              </div>
              <div className="p-5 text-xs leading-relaxed">
                <div><span className="text-purple-400">import</span> <span className="text-caddy-accent">cadquery</span> <span className="text-purple-400">as</span> <span className="text-caddy-accent">cq</span></div>
                <div className="mt-2"><span className="text-caddy-light/50"># L-Bracket: 50×50×5mm, 6mm holes</span></div>
                <div><span className="text-caddy-bone">result</span> = (<span className="text-caddy-accent">cq</span>.Workplane(<span className="text-green-300">"XY"</span>)</div>
                <div className="pl-4">.<span className="text-caddy-accent">box</span>(<span className="text-amber-300">50</span>, <span className="text-amber-300">50</span>, <span className="text-amber-300">5</span>)</div>
                <div className="pl-4">.<span className="text-caddy-accent">faces</span>(<span className="text-green-300">"&gt;Z"</span>).workplane()</div>
                <div className="pl-4">.<span className="text-caddy-accent">cboreHole</span>(<span className="text-amber-300">6</span>, <span className="text-amber-300">10</span>, <span className="text-amber-300">3</span>,</div>
                <div className="pl-8">spacing=(<span className="text-amber-300">25</span>, <span className="text-amber-300">25</span>))</div>
                <div className="pl-4">.<span className="text-caddy-accent">fillet</span>(<span className="text-amber-300">2</span>))</div>
                <div className="mt-2"><span className="text-caddy-accent">cq</span>.exporters.<span className="text-caddy-accent">export</span>(result, <span className="text-green-300">"bracket.step"</span>)</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* STATS */}
      <section className="py-16 border-y border-caddy-gray/50">
        <div className="max-w-5xl mx-auto px-6 grid grid-cols-2 md:grid-cols-4 gap-8">
          {[
            { value: '6M+', label: 'Professional CAD Users' },
            { value: '10M+', label: 'Engineering Students' },
            { value: '70%+', label: 'Generation Accuracy' },
            { value: '10+', label: 'Supported Part Types' },
          ].map((s, i) => (
            <div key={i} className="text-center">
              <div className="text-3xl font-bold text-caddy-wine mb-1">{s.value}</div>
              <div className="mono text-[10px] text-caddy-light tracking-wider">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* PROJECT MANAGEMENT */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div className="glass rounded-xl p-5">
              <div className="mono text-[10px] text-caddy-light/50 mb-4">PROJECT DASHBOARD</div>
              <div className="grid grid-cols-3 gap-3 mb-4">
                {[
                  { label: 'Parts', value: '24' },
                  { label: 'BOM Items', value: '156' },
                  { label: 'Milestones', value: '4/7' },
                ].map((s) => (
                  <div key={s.label} className="bg-caddy-gray/50 rounded-lg p-3 text-center">
                    <div className="text-xl font-bold text-caddy-wine">{s.value}</div>
                    <div className="mono text-[9px] text-caddy-light">{s.label}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                {[
                  { task: 'Design motor mount', status: 'done', who: 'Alex' },
                  { task: 'FEA stress analysis', status: 'active', who: 'Sarah' },
                  { task: 'Generate BOM export', status: 'pending', who: 'You' },
                  { task: 'CNC toolpath generation', status: 'pending', who: 'Unassigned' },
                ].map((t, i) => (
                  <div key={i} className="flex items-center justify-between p-2.5 rounded-lg bg-caddy-gray/30 mono text-xs">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${
                        t.status === 'done' ? 'bg-green-400' :
                        t.status === 'active' ? 'bg-caddy-wine animate-pulse' :
                        'bg-caddy-light/30'
                      }`} />
                      <span className={t.status === 'done' ? 'text-caddy-light/50 line-through' : ''}>{t.task}</span>
                    </div>
                    <span className="text-caddy-light/50">{t.who}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-3">PILLAR 03</span>
              <h2 className="text-4xl font-bold mb-4">Engineering project<br /><span className="text-wine-gradient">management</span></h2>
              <p className="text-caddy-light leading-relaxed mb-6 text-sm">
                BOM tracking, milestone management, version control, task assignment. 
                Everything you need to go from prototype to production.
              </p>
              <a href="/projects" className="inline-block bg-caddy-wine text-caddy-bone px-6 py-3 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition btn-press">
                View Projects →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-32 px-6 text-center">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-4xl md:text-6xl font-bold mb-6">
            Stop designing alone.<br />
            <span className="text-wine-gradient">Start engineering together.</span>
          </h2>
          <p className="mono text-sm text-caddy-light mb-10">
            The first platform where engineering projects go from concept to manufactured part.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <a href="/signup" className="bg-caddy-wine text-caddy-bone px-10 py-4 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition animate-glow btn-press">
              Get Started — Free
            </a>
            <a href="/cad" className="border border-caddy-gray text-caddy-bone px-10 py-4 rounded-lg mono text-sm hover:border-caddy-wine/50 transition btn-press">
              Try CAD Generation
            </a>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-caddy-gray/50 py-10 px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 bg-caddy-wine rounded flex items-center justify-center">
              <span className="text-caddy-bone font-bold text-[9px] mono">C</span>
            </div>
            <span className="mono text-xs text-caddy-light">CADDY</span>
          </div>
          <span className="mono text-[9px] text-caddy-light/30">AI-Powered Engineering Ecosystem</span>
        </div>
      </footer>
    </div>
  )
}
