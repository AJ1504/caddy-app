'use client'

const activity = [
  { user: 'Alex', action: 'updated motor mount STEP file', time: '2 min ago', project: 'Quadruped Robot v2' },
  { user: 'Sarah', action: 'added FEA stress analysis results', time: '15 min ago', project: 'Quadruped Robot v2' },
  { user: 'Carlos', action: 'approved CNC toolpath for housing', time: '1 hr ago', project: 'CNC Spindle Housing' },
  { user: 'You', action: 'created drone frame arm sketch', time: '2 hrs ago', project: 'Drone Frame X4' },
  { user: 'Mike', action: 'commented on PCB layout review', time: '3 hrs ago', project: 'Quadruped Robot v2' },
]

const comments = [
  { user: 'Alex', text: 'The motor mount fillets need to be at least 2mm for the FEA to pass. Can you update?', time: '10 min ago' },
  { user: 'Sarah', text: 'FEA shows stress concentration at the bracket joint. Adding a gusset should fix it.', time: '25 min ago' },
  { user: 'You', text: 'Updated the STEP file with 3mm fillets. Re-running FEA now.', time: '5 min ago' },
]

export default function CollaboratePage() {
  return (
    <div className="max-w-6xl mx-auto px-6 py-12">
      <div className="mb-10">
        <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-2">PILLAR 04</span>
        <h1 className="text-4xl font-bold mb-2">Collaboration</h1>
        <p className="mono text-sm text-caddy-light">Real-time team editing. Comments, annotations, review workflows.</p>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {/* Activity feed */}
        <div className="md:col-span-2 space-y-6">
          {/* Live session indicator */}
          <div className="glass-wine rounded-xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 bg-green-400 rounded-full animate-pulse" />
              <span className="mono text-xs">3 team members online</span>
            </div>
            <div className="flex -space-x-2">
              {['A', 'S', 'M'].map((initial, i) => (
                <div key={i} className="w-7 h-7 bg-caddy-wine/30 rounded-full flex items-center justify-center mono text-xs text-caddy-bone border-2 border-caddy-dark">
                  {initial}
                </div>
              ))}
            </div>
          </div>

          {/* Comments / Review */}
          <div className="glass rounded-xl p-5">
            <div className="mono text-[10px] text-caddy-light/50 mb-4">REVIEW THREAD — Motor Mount v3</div>
            <div className="space-y-4">
              {comments.map((c, i) => (
                <div key={i} className="flex gap-3">
                  <div className="w-8 h-8 bg-caddy-wine/20 rounded-full flex items-center justify-center mono text-xs text-caddy-wine shrink-0">
                    {c.user[0]}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="mono text-xs font-medium">{c.user}</span>
                      <span className="mono text-[10px] text-caddy-light/30">{c.time}</span>
                    </div>
                    <p className="text-sm text-caddy-light">{c.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex gap-3">
              <input className="flex-1 bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-2.5 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none placeholder:text-caddy-light/30"
                placeholder="Add a comment..." />
              <button className="bg-caddy-wine text-caddy-bone px-4 py-2.5 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press">
                Send
              </button>
            </div>
          </div>

          {/* CAD viewer placeholder */}
          <div className="glass rounded-xl overflow-hidden">
            <div className="terminal-header">
              <div className="terminal-dot bg-red-500" />
              <div className="terminal-dot bg-yellow-500" />
              <div className="terminal-dot bg-green-500" />
              <span className="mono text-[10px] text-caddy-light ml-2">3d-viewer — motor_mount_v3.step</span>
            </div>
            <div className="h-64 bg-gradient-to-br from-caddy-dark to-caddy-gray flex items-center justify-center">
              <div className="text-center">
                <div className="text-4xl mb-2">⚙️</div>
                <p className="mono text-xs text-caddy-light">Collaborative 3D Viewer</p>
                <p className="mono text-[10px] text-caddy-light/30 mt-1">Real-time annotations & markups</p>
              </div>
            </div>
          </div>
        </div>

        {/* Activity sidebar */}
        <div>
          <div className="glass rounded-xl p-5">
            <div className="mono text-[10px] text-caddy-light/50 mb-4">RECENT ACTIVITY</div>
            <div className="space-y-4">
              {activity.map((a, i) => (
                <div key={i} className="flex gap-3">
                  <div className="w-6 h-6 bg-caddy-wine/15 rounded-full flex items-center justify-center mono text-[9px] text-caddy-wine shrink-0 mt-0.5">
                    {a.user[0]}
                  </div>
                  <div>
                    <div className="text-xs"><span className="font-medium">{a.user}</span> <span className="text-caddy-light">{a.action}</span></div>
                    <div className="mono text-[9px] text-caddy-light/30 mt-0.5">{a.project} · {a.time}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
