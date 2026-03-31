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

    // Try backend first, fall back to demo
    try {
      const res = await fetch('http://localhost:8000/api/text-to-cad', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
        signal: AbortSignal.timeout(3000),
      })
      if (res.ok) {
        const data = await res.json()
        setResult(data)
        return
      }
    } catch {}

    // Demo mode — simulate result
    setTimeout(() => {
      const p = prompt.toLowerCase()
      let partType = 'Block'
      let dims: any = { length: 50, width: 30, height: 10 }
      if (p.includes('bracket') || p.includes('l-')) { partType = 'L-Bracket'; dims = { width: 50, height: 50, thickness: 5, hole_diameter: 6, hole_spacing: 25 } }
      else if (p.includes('gear')) { partType = 'Gear'; dims = { module: 2, num_teeth: 20, face_width: 10, bore_diameter: 8 } }
      else if (p.includes('cylinder') || p.includes('tube')) { partType = 'Cylinder'; dims = { diameter: 20, height: 40, wall_thickness: 0 } }
      else if (p.includes('shaft')) { partType = 'Shaft'; dims = { diameter: 15, length: 60, keyway_width: 5, keyway_depth: 3 } }
      else if (p.includes('plate')) { partType = 'Plate'; dims = { length: 100, width: 60, thickness: 5, hole_diameter: 6, hole_pattern: [3, 2] } }
      else if (p.includes('sphere') || p.includes('ball')) { partType = 'Sphere'; dims = { radius: 25 } }

      const codeMap: Record<string, string> = {
        'L-Bracket': `import cadquery as cq\n\nresult = (cq.Workplane("XY")\n    .box(50, 50, 5)\n    .faces(">Z").workplane()\n    .cboreHole(6, 10, 3, spacing=(25, 25))\n    .edges("|Z").fillet(2.5))\n\ncq.exporters.export(result, "bracket.step")\ncq.exporters.export(result, "bracket.stl")`,
        'Gear': `import cadquery as cq\n\nresult = (cq.Workplane("XY")\n    .cylinder(10, 22)\n    .faces(">Z").workplane()\n    .hole(8))\n\ncq.exporters.export(result, "gear.step")\ncq.exporters.export(result, "gear.stl")`,
        'Cylinder': `import cadquery as cq\n\nresult = cq.Workplane("XY").cylinder(40, 10)\n\ncq.exporters.export(result, "cylinder.step")\ncq.exporters.export(result, "cylinder.stl")`,
        'Shaft': `import cadquery as cq\n\nresult = (cq.Workplane("XY")\n    .cylinder(60, 7.5)\n    .faces(">Z").workplane()\n    .rect(5, 15).cutBlind(-3)\n    .chamfer(0.5))\n\ncq.exporters.export(result, "shaft.step")\ncq.exporters.export(result, "shaft.stl")`,
        'Plate': `import cadquery as cq\n\npts = [(x*33-33, y*30-15) for x in range(3) for y in range(2)]\nresult = (cq.Workplane("XY")\n    .box(100, 60, 5)\n    .faces(">Z").workplane()\n    .pushPoints(pts).hole(6))\n\ncq.exporters.export(result, "plate.step")\ncq.exporters.export(result, "plate.stl")`,
        'Sphere': `import cadquery as cq\n\nresult = cq.Workplane("XY").sphere(25)\n\ncq.exporters.export(result, "sphere.step")\ncq.exporters.export(result, "sphere.stl")`,
        'Block': `import cadquery as cq\n\nresult = (cq.Workplane("XY")\n    .box(50, 30, 10)\n    .edges("|Z").fillet(2))\n\ncq.exporters.export(result, "block.step")\ncq.exporters.export(result, "block.stl")`,
      }

      setResult({
        id: 'demo-' + Date.now(),
        part_type: partType,
        dimensions: dims,
        features: ['fillet', 'cboreHole'],
        confidence: 0.82,
        code: codeMap[partType] || codeMap['Block'],
        step_url: '#',
        stl_url: '#',
      })
      setGenerating(false)
    }, 2000)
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
                {result.step_url !== '#' ? (
                  <>
                    <a href={`http://localhost:8000${result.step_url}`} className="flex-1 bg-caddy-wine text-caddy-bone py-3 rounded-lg mono text-xs font-medium hover:bg-caddy-wine-bright transition btn-press text-center">Download STEP</a>
                    <a href={`http://localhost:8000${result.stl_url}`} className="flex-1 bg-caddy-gray text-caddy-bone py-3 rounded-lg mono text-xs font-medium hover:bg-caddy-muted transition btn-press border border-caddy-wine/20 text-center">Download STL</a>
                  </>
                ) : (
                  <>
                    <button className="flex-1 bg-caddy-wine/50 text-caddy-bone/50 py-3 rounded-lg mono text-xs font-medium cursor-not-allowed text-center">Download STEP</button>
                    <button className="flex-1 bg-caddy-gray/50 text-caddy-bone/50 py-3 rounded-lg mono text-xs font-medium cursor-not-allowed text-center border border-caddy-gray">Download STL</button>
                  </>
                )}
              </div>
              {result.step_url === '#' && (
                <p className="mono text-[9px] text-caddy-light/30 text-center">Start the backend to enable downloads</p>
              )}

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
