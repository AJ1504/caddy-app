import { createJob } from './stress-job.js'
const buffers = (o, s = new Set()) => { if (ArrayBuffer.isView(o)) s.add(o.buffer); else if (o && typeof o === 'object') Object.values(o).forEach(q => buffers(q, s)); return s }
const job = createJob(m => postMessage(m, [...buffers(m.value)])); onmessage = e => job(e.data)
