'use client'
import { useState } from 'react'

const boards = [
  {
    id: 1, title: 'Servo Motor Selection', category: 'Components',
    items: [
      { type: 'datasheet', title: 'Dynamixel XM430-W350', source: 'ROBOTIS', tags: ['servo', 'dynamixel', 'robotics'] },
      { type: 'paper', title: 'Actuator Selection for Humanoid Robots', source: 'IEEE 2023', tags: ['actuator', 'humanoid'] },
      { type: 'comparison', title: 'Servo Motor Comparison Chart', source: 'Caddy AI', tags: ['comparison', 'torque'] },
    ],
    pins: 12, collaborators: 3
  },
  {
    id: 2, title: 'Material Properties — Aluminum Alloys', category: 'Materials',
    items: [
      { type: 'datasheet', title: 'AL-6061-T6 Properties', source: 'ASM International', tags: ['aluminum', '6061'] },
      { type: 'datasheet', title: 'AL-7075-T6 Properties', source: 'ASM International', tags: ['aluminum', '7075'] },
      { type: 'paper', title: 'Fatigue Behavior of 6061-T6', source: 'ScienceDirect', tags: ['fatigue', 'aluminum'] },
    ],
    pins: 8, collaborators: 2
  },
  {
    id: 3, title: 'PCB Design References', category: 'Electronics',
    items: [
      { type: 'reference', title: 'KiCad Best Practices', source: 'KiCad Docs', tags: ['pcb', 'kicad'] },
      { type: 'patent', title: 'High-Density Interconnect PCB', source: 'USPTO', tags: ['hdi', 'pcb'] },
    ],
    pins: 6, collaborators: 1
  },
]

export default function ResearchPage() {
  const [filter, setFilter] = useState('All')
  const categories = ['All', 'Components', 'Materials', 'Electronics', 'Mechanisms', 'Thermal']

  return (
    <div className="max-w-6xl mx-auto px-6 py-12">
      <div className="flex items-center justify-between mb-10">
        <div>
          <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-2">PILLAR 02</span>
          <h1 className="text-4xl font-bold mb-2">Research Boards</h1>
          <p className="mono text-sm text-caddy-light">Pinterest for engineering. AI pulls papers, patents, datasheets.</p>
        </div>
        <button className="bg-caddy-wine text-caddy-bone px-5 py-2.5 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press">
          + New Board
        </button>
      </div>

      {/* Filters */}
      <div className="flex gap-2 mb-8 flex-wrap">
        {categories.map((c) => (
          <button key={c} onClick={() => setFilter(c)}
            className={`px-4 py-2 rounded-lg mono text-xs transition-all ${
              filter === c ? 'bg-caddy-wine text-caddy-bone' : 'bg-caddy-gray/50 text-caddy-light border border-caddy-gray'
            }`}>{c}</button>
        ))}
      </div>

      {/* AI Research bar */}
      <div className="terminal rounded-xl overflow-hidden mb-8">
        <div className="terminal-header">
          <div className="terminal-dot bg-red-500" />
          <div className="terminal-dot bg-yellow-500" />
          <div className="terminal-dot bg-green-500" />
          <span className="mono text-[10px] text-caddy-light ml-2">caddy-research — AI research assistant</span>
        </div>
        <div className="p-4 flex gap-3">
          <input className="flex-1 bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-2.5 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none placeholder:text-caddy-light/30"
            placeholder='Ask AI to find papers, patents, or datasheets... "Find servo motors with >5Nm torque"' />
          <button className="bg-caddy-wine text-caddy-bone px-5 py-2.5 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press">
            Search
          </button>
        </div>
      </div>

      {/* Boards grid */}
      <div className="grid md:grid-cols-3 gap-5">
        {boards.map((board) => (
          <div key={board.id} className="card-hover glass rounded-xl overflow-hidden">
            <div className="p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="mono text-[9px] text-caddy-wine/50 tracking-wider">{board.category.toUpperCase()}</span>
                <span className="mono text-[9px] text-caddy-light/30">{board.pins} pins</span>
              </div>
              <h3 className="font-semibold mb-4">{board.title}</h3>
              <div className="space-y-2">
                {board.items.map((item, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-caddy-gray/30 mono text-[11px]">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`px-1.5 py-0.5 rounded text-[9px] ${
                        item.type === 'paper' ? 'bg-blue-500/15 text-blue-400' :
                        item.type === 'datasheet' ? 'bg-green-500/15 text-green-400' :
                        item.type === 'patent' ? 'bg-amber-500/15 text-amber-400' :
                        'bg-caddy-gray text-caddy-light'
                      }`}>{item.type}</span>
                      <span className="text-caddy-light/40">{item.source}</span>
                    </div>
                    <div className="text-caddy-bone">{item.title}</div>
                    <div className="flex gap-1 mt-1.5">
                      {item.tags.map((tag) => (
                        <span key={tag} className="text-[9px] px-1.5 py-0.5 bg-caddy-wine/10 text-caddy-wine/60 rounded">#{tag}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-4 mono text-[10px] text-caddy-light/40">
                <span>{board.collaborators} collaborators</span>
                <span className="text-caddy-wine/60 hover:text-caddy-wine cursor-pointer transition">Open board →</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
