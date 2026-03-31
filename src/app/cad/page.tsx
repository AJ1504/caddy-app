'use client'
import { useState } from 'react'

const partTypes = [
  { name: 'Block', ops: 'box() + fillet()', desc: 'length, width, height, fillet_radius' },
  { name: 'Cylinder', ops: 'cylinder() + shell()', desc: 'diameter, height, wall_thickness' },
  { name: 'L-Bracket', ops: 'box() + cut() + fillet()', desc: 'width, height, thickness, hole_diameter' },
  { name: 'Gear', ops: 'cylinder() + tooth array', desc: 'module, num_teeth, face_width, bore' },
  { name: 'Shaft', ops: 'cylinder() + chamfer() + keyway', desc: 'diameter, length, keyway_width' },
  { name: 'Plate w/ Holes', ops: 'box() + cBoreHole() array', desc: 'length, width, thickness, hole_pattern' },
  { name: 'Sphere', ops: 'sphere()', desc: 'radius' },
  { name: 'Cone', ops: 'cone()', desc: 'base_radius, top_radius, height' },
]

export default function CadPage() {
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<'text' | 'image'>('text')
  const [generating, setGenerating] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [error, setError] = useState('')

  const generate = async () => {
    if (!prompt) return
    setGenerating(true)
    setError('')
    setResult(null)

    try {
      const res = await fetch('http://localhost:8000/api/text-to-cad', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      })

      if (!res.ok) throw new Error(`API error: ${res.status}`)
      const data = await res.json()
      setResult(data)
    } catch (err: any) {
      setError(err.message || 'Failed to generate. Is the backend running on port 8000?')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-12">
      <div className="mb-10">
        <span className="mono text-[10px] tracking-[0.4em] text-caddy-wine/60 block mb-2">PILLAR 01</span>
        <h1 className="text-4xl font-bold mb-2">AI CAD Generation</h1>
        <p className="mono text-sm text-caddy-light">Text or image → parametric 3D model (STEP/STL)</p>
      </div>

      {/* Mode toggle */}
      <div className="flex gap-2 mb-6">
        <button onClick={() => setMode('text')} className={`px-4 py-2 rounded-lg mono text-xs transition-all ${
          mode === 'text' ? 'bg-caddy-wine text-caddy-bone' : 'bg-caddy-gray/50 text-caddy-light border border-caddy-gray'
        }`}>Text-to-CAD</button>
        <button onClick={() => setMode('image')} className={`px-4 py-2 rounded-lg mono text-xs transition-all ${
          mode === 'image' ? 'bg-caddy-wine text-caddy-bone' : 'bg-caddy-gray/50 text-caddy-light border border-caddy-gray'
        }`}>Image-to-CAD</button>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        {/* Input */}
        <div>
          <div className="terminal rounded-xl overflow-hidden mb-6">
            <div className="terminal-header">
              <div className="terminal-dot bg-red-500" />
              <div className="terminal-dot bg-yellow-500" />
              <div className="terminal-dot bg-green-500" />
              <span className="mono text-[10px] text-caddy-light ml-2">caddy-cad — {mode}</span>
            </div>
            <div className="p-5">
              <label className="mono text-[10px] text-caddy-light/50 block mb-2">
                {mode === 'text' ? 'DESCRIBE YOUR PART' : 'UPLOAD REFERENCE IMAGE'}
              </label>
              {mode === 'text' ? (
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4}
                  className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none resize-none placeholder:text-caddy-light/30"
                  placeholder='e.g. "L-bracket, 50x50x5mm, 6mm mounting holes, filleted edges"' />
              ) : (
                <div className="border-2 border-dashed border-caddy-gray rounded-lg p-8 text-center hover:border-caddy-wine/50 transition cursor-pointer">
                  <div className="text-3xl mb-2">📷</div>
                  <p className="mono text-xs text-caddy-light">Drop image or click to upload</p>
                </div>
              )}
              {error && <div className="mt-3 p-3 rounded-lg bg-red-500/10 border border-red-500/20 mono text-xs text-red-400">{error}</div>}
              <button onClick={generate} disabled={generating || !prompt}
                className="w-full mt-4 bg-caddy-wine text-caddy-bone py-3 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition disabled:opacity-50 btn-press">
                {generating ? 'Generating...' : 'Generate CAD →'}
              </button>
            </div>
          </div>

          {/* Supported types */}
          <div className="glass rounded-xl p-5">
            <div className="mono text-[10px] text-caddy-light/50 mb-3">SUPPORTED PART TYPES</div>
            <div className="space-y-2">
              {partTypes.map((p) => (
                <div key={p.name} className="flex items-center justify-between p-2 rounded-lg bg-caddy-gray/20 mono text-xs">
                  <div>
                    <div className="text-caddy-bone">{p.name}</div>
                    <div className="text-[9px] text-caddy-light/40 mt-0.5">{p.desc}</div>
                  </div>
                  <span className="text-caddy-light/30 text-[10px]">{p.ops}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Output */}
        <div>
          {result ? (
            <div className="space-y-4 animate-fade-up">
              {/* 3D Preview */}
              <div className="glass rounded-xl overflow-hidden">
                <div className="terminal-header">
                  <div className="terminal-dot bg-red-500" />
                  <div className="terminal-dot bg-yellow-500" />
                  <div className="terminal-dot bg-green-500" />
                  <span className="mono text-[10px] text-caddy-light ml-2">3d-viewer — {result.part_type}</span>
                </div>
                <div className="h-64 bg-gradient-to-br from-caddy-dark to-caddy-gray flex items-center justify-center">
                  <div className="text-center">
                    <div className="text-4xl mb-2 animate-float">⚙️</div>
                    <p className="mono text-xs text-caddy-bone">{result.part_type} generated</p>
                    <p className="mono text-[10px] text-caddy-light/30">STEP + STL ready for download</p>
                  </div>
                </div>
              </div>

              {/* Generated code */}
              <div className="terminal rounded-xl overflow-hidden">
                <div className="terminal-header">
                  <div className="terminal-dot bg-red-500" />
                  <div className="terminal-dot bg-yellow-500" />
                  <div className="terminal-dot bg-green-500" />
                  <span className="mono text-[10px] text-caddy-light ml-2">generated_model.py</span>
                </div>
                <div className="p-5 text-xs leading-relaxed overflow-x-auto max-h-64 overflow-y-auto">
                  {result.code.split('\n').map((line: string, i: number) => (
                    <div key={i} className={
                      line.startsWith('import') ? 'text-purple-400' :
                      line.startsWith('#') ? 'text-caddy-light/50' :
                      line.includes('cq.') ? 'text-caddy-accent' :
                      line.includes('"') ? 'text-green-300' :
                      'text-caddy-bone'
                    }>{line || '\u00A0'}</div>
                  ))}
                </div>
              </div>

              {/* Downloads */}
              <div className="flex gap-3">
                <a href={`http://localhost:8000${result.step_url}`}
                  className="flex-1 bg-caddy-wine text-caddy-bone py-3 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press text-center">
                  Download STEP
                </a>
                <a href={`http://localhost:8000${result.stl_url}`}
                  className="flex-1 bg-caddy-gray text-caddy-bone py-3 rounded-lg mono text-xs font-medium hover:bg-caddy-muted transition btn-press border border-caddy-wine/20 text-center">
                  Download STL
                </a>
              </div>

              {/* Extraction results */}
              <div className="glass rounded-xl p-4 mono text-xs">
                <div className="text-caddy-light/50 mb-2">EXTRACTION RESULTS</div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div><span className="text-caddy-light/40">Type:</span> <span className="text-caddy-bone">{result.part_type}</span></div>
                  <div><span className="text-caddy-light/40">Confidence:</span> <span className="text-green-400">{(result.confidence * 100).toFixed(0)}%</span></div>
                  {Object.entries(result.dimensions).map(([k, v]) => (
                    <div key={k}><span className="text-caddy-light/40">{k}:</span> <span className="text-caddy-bone">{String(v)}mm</span></div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="glass rounded-xl h-full flex items-center justify-center min-h-[400px]">
              <div className="text-center">
                <div className="text-5xl mb-4 opacity-20">⚙️</div>
                <p className="mono text-sm text-caddy-light/40">Your generated model will appear here</p>
                <p className="mono text-[10px] text-caddy-light/20 mt-1">Type a prompt and click Generate</p>
                <p className="mono text-[9px] text-caddy-light/10 mt-2">Backend must be running on localhost:8000</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
