'use client'
import { useState } from 'react'

const schedule = [
  { time: '09:00', task: 'Review FEA results for motor mount', type: 'review', project: 'Quadruped Robot' },
  { time: '10:30', task: 'CAD session — finalize housing dimensions', type: 'cad', project: 'CNC Spindle' },
  { time: '12:00', task: 'Lunch break', type: 'break', project: '' },
  { time: '13:00', task: 'Team sync — PCB layout review', type: 'meeting', project: 'Quadruped Robot' },
  { time: '14:30', task: 'Generate BOM export + cost analysis', type: 'task', project: 'Quadruped Robot' },
  { time: '16:00', task: 'Research — drone motor selection', type: 'research', project: 'Drone Frame X4' },
]

export default function OsPage() {
  const [listening, setListening] = useState(false)

  return (
    <div className="max-w-5xl mx-auto px-6 py-12">
      <div className="mb-10">
        <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-2">PILLAR 05</span>
        <h1 className="text-4xl font-bold mb-2">Caddy OS</h1>
        <p className="mono text-sm text-caddy-light">AI scheduling co-pilot. Voice-in, voice-out. Claude API.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        {/* Voice interface */}
        <div>
          <div className="glass rounded-xl p-6 mb-6">
            <div className="text-center mb-6">
              <button
                onClick={() => setListening(!listening)}
                className={`w-24 h-24 rounded-full flex items-center justify-center text-3xl transition-all ${
                  listening ? 'bg-caddy-wine animate-glow scale-110' : 'bg-caddy-gray hover:bg-caddy-wine/30'
                }`}>
                🎙️
              </button>
              <p className="mono text-xs text-caddy-light mt-3">
                {listening ? 'Listening...' : 'Tap to speak'}
              </p>
            </div>
            <div className="terminal rounded-lg overflow-hidden">
              <div className="terminal-header">
                <div className="terminal-dot bg-red-500" />
                <div className="terminal-dot bg-yellow-500" />
                <div className="terminal-dot bg-green-500" />
                <span className="mono text-[10px] text-caddy-light ml-2">caddy-os — voice agent</span>
              </div>
              <div className="p-4 text-xs">
                <div className="mb-3">
                  <span className="text-caddy-wine mono">You:</span>
                  <span className="text-caddy-light ml-2">"Schedule FEA review for tomorrow at 10am"</span>
                </div>
                <div className="mb-3">
                  <span className="text-green-400 mono">Caddy:</span>
                  <span className="text-caddy-bone ml-2">"Done. Added FEA review to your calendar for tomorrow at 10:00 AM. Should I also block time for the CAD session after?"</span>
                </div>
                <div className="mb-3">
                  <span className="text-caddy-wine mono">You:</span>
                  <span className="text-caddy-light ml-2">"Yes, block 2 hours"</span>
                </div>
                <div>
                  <span className="text-green-400 mono">Caddy:</span>
                  <span className="text-caddy-bone ml-2">"Blocked 10:00 AM - 12:00 PM for FEA review + CAD session. Your morning is now fully scheduled."</span>
                </div>
              </div>
            </div>
          </div>

          {/* Voice commands */}
          <div className="glass rounded-xl p-5">
            <div className="mono text-[10px] text-caddy-light/50 mb-3">VOICE COMMANDS</div>
            <div className="space-y-2 mono text-xs">
              {[
                '"Schedule [task] for [time]"',
                '"What\'s my next task?"',
                '"Move the BOM review to 3pm"',
                '"How many parts are left to design?"',
                '"Generate a progress report"',
              ].map((cmd, i) => (
                <div key={i} className="p-2 rounded bg-caddy-gray/20 text-caddy-light/60 italic">{cmd}</div>
              ))}
            </div>
          </div>
        </div>

        {/* Daily schedule */}
        <div>
          <div className="glass rounded-xl p-5">
            <div className="mono text-[10px] text-caddy-light/50 mb-4">TODAY'S SCHEDULE</div>
            <div className="space-y-3">
              {schedule.map((s, i) => (
                <div key={i} className="flex gap-4 p-3 rounded-lg bg-caddy-gray/20">
                  <div className="mono text-xs text-caddy-wine font-medium w-12 shrink-0">{s.time}</div>
                  <div className="flex-1">
                    <div className="text-sm">{s.task}</div>
                    {s.project && <div className="mono text-[9px] text-caddy-light/40 mt-0.5">{s.project}</div>}
                  </div>
                  <span className={`mono text-[9px] px-2 py-0.5 rounded h-fit ${
                    s.type === 'cad' ? 'bg-caddy-wine/15 text-caddy-wine' :
                    s.type === 'review' ? 'bg-blue-500/15 text-blue-400' :
                    s.type === 'meeting' ? 'bg-purple-500/15 text-purple-400' :
                    s.type === 'research' ? 'bg-amber-500/15 text-amber-400' :
                    'bg-caddy-gray text-caddy-light/50'
                  }`}>{s.type}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-3 mt-4">
            {[
              { label: 'Tasks Today', value: '5' },
              { label: 'Hours Blocked', value: '6.5' },
              { label: 'AI Suggestions', value: '3' },
            ].map((s) => (
              <div key={s.label} className="glass rounded-xl p-3 text-center">
                <div className="text-xl font-bold text-caddy-wine">{s.value}</div>
                <div className="mono text-[9px] text-caddy-light">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
