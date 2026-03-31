'use client'
import { useState } from 'react'

const projects = [
  {
    id: 1, name: 'Quadruped Robot v2', status: 'Active', progress: 68,
    parts: 24, bomItems: 156, milestones: { done: 4, total: 7 },
    tasks: [
      { name: 'Design motor mount', status: 'done', assignee: 'Alex' },
      { name: 'FEA stress analysis', status: 'active', assignee: 'Sarah' },
      { name: 'Generate BOM export', status: 'pending', assignee: 'You' },
    ],
    team: ['Alex (Mechanical)', 'Sarah (FEA)', 'Mike (Electronics)']
  },
  {
    id: 2, name: 'CNC Spindle Housing', status: 'Review', progress: 92,
    parts: 8, bomItems: 34, milestones: { done: 6, total: 7 },
    tasks: [
      { name: 'Final tolerance check', status: 'active', assignee: 'You' },
      { name: 'Generate CNC toolpath', status: 'pending', assignee: 'You' },
    ],
    team: ['You (Lead)', 'Carlos (CNC)']
  },
  {
    id: 3, name: 'Drone Frame X4', status: 'Planning', progress: 15,
    parts: 12, bomItems: 0, milestones: { done: 1, total: 6 },
    tasks: [
      { name: 'Define arm geometry', status: 'active', assignee: 'You' },
      { name: 'Motor selection', status: 'pending', assignee: 'Unassigned' },
      { name: 'Battery mount design', status: 'pending', assignee: 'Unassigned' },
    ],
    team: ['You (Lead)']
  },
]

export default function ProjectsPage() {
  const [selectedProject, setSelectedProject] = useState(projects[0])

  return (
    <div className="max-w-7xl mx-auto px-6 py-12">
      <div className="flex items-center justify-between mb-10">
        <div>
          <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-2">PILLAR 03</span>
          <h1 className="text-4xl font-bold mb-2">Projects</h1>
          <p className="mono text-sm text-caddy-light">BOM tracking, milestones, version control.</p>
        </div>
        <button className="bg-caddy-wine text-caddy-bone px-5 py-2.5 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press">
          + New Project
        </button>
      </div>

      <div className="grid md:grid-cols-4 gap-6">
        {/* Project list */}
        <div className="space-y-3">
          {projects.map((p) => (
            <div key={p.id}
              onClick={() => setSelectedProject(p)}
              className={`p-4 rounded-xl cursor-pointer transition-all ${
                selectedProject.id === p.id ? 'glass-wine border-2 border-caddy-wine/30' : 'glass hover:border-caddy-wine/20'
              }`}>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold text-sm">{p.name}</h3>
                <span className={`mono text-[9px] px-2 py-0.5 rounded ${
                  p.status === 'Active' ? 'bg-green-500/15 text-green-400' :
                  p.status === 'Review' ? 'bg-amber-500/15 text-amber-400' :
                  'bg-blue-500/15 text-blue-400'
                }`}>{p.status}</span>
              </div>
              <div className="h-1.5 bg-caddy-gray/50 rounded-full overflow-hidden mb-2">
                <div className="h-full bg-gradient-to-r from-caddy-wine-dim to-caddy-wine rounded-full progress-fill" style={{ width: `${p.progress}%` }} />
              </div>
              <div className="mono text-[10px] text-caddy-light/50">{p.parts} parts · {p.bomItems} BOM items</div>
            </div>
          ))}
        </div>

        {/* Project detail */}
        <div className="md:col-span-3 glass rounded-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold">{selectedProject.name}</h2>
              <p className="mono text-xs text-caddy-light mt-1">{selectedProject.team.join(' · ')}</p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-bold text-caddy-wine">{selectedProject.progress}%</div>
              <div className="mono text-[10px] text-caddy-light">complete</div>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-4 gap-3 mb-6">
            {[
              { label: 'Parts', value: selectedProject.parts },
              { label: 'BOM Items', value: selectedProject.bomItems },
              { label: 'Milestones', value: `${selectedProject.milestones.done}/${selectedProject.milestones.total}` },
              { label: 'Team', value: selectedProject.team.length },
            ].map((s) => (
              <div key={s.label} className="bg-caddy-gray/30 rounded-lg p-3 text-center">
                <div className="text-lg font-bold text-caddy-wine">{s.value}</div>
                <div className="mono text-[9px] text-caddy-light">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Milestones */}
          <div className="mb-6">
            <div className="mono text-[10px] text-caddy-light/50 mb-3">MILESTONES</div>
            <div className="flex gap-2">
              {Array.from({ length: selectedProject.milestones.total }).map((_, i) => (
                <div key={i} className={`flex-1 h-3 rounded-full ${
                  i < selectedProject.milestones.done ? 'bg-caddy-wine' :
                  i === selectedProject.milestones.done ? 'bg-caddy-wine/40 animate-pulse' :
                  'bg-caddy-gray/50'
                }`} />
              ))}
            </div>
          </div>

          {/* Tasks */}
          <div>
            <div className="mono text-[10px] text-caddy-light/50 mb-3">TASKS</div>
            <div className="space-y-2">
              {selectedProject.tasks.map((t, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-caddy-gray/20 mono text-xs">
                  <div className="flex items-center gap-2">
                    <div className={`w-2.5 h-2.5 rounded-full ${
                      t.status === 'done' ? 'bg-green-400' :
                      t.status === 'active' ? 'bg-caddy-wine animate-pulse' :
                      'bg-caddy-light/30'
                    }`} />
                    <span className={t.status === 'done' ? 'text-caddy-light/40 line-through' : ''}>{t.name}</span>
                  </div>
                  <span className="text-caddy-light/50">{t.assignee}</span>
                </div>
              ))}
              <button className="w-full p-3 rounded-lg border border-dashed border-caddy-gray text-caddy-light/30 mono text-xs hover:border-caddy-wine/30 hover:text-caddy-light/50 transition">
                + Add task
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
