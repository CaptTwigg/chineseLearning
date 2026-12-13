/* On-device Mandarin speech recognition worker (sherpa-onnx WebAssembly, offline recognizer).
 * Assets come from a Hugging Face space (CORS-enabled) and are cached in the Cache API so the
 * ~370 MB model downloads only once. Protocol:
 *   -> {type:'init', base}            <- {type:'progress', loaded, total} ... {type:'ready'} | {type:'error', message}
 *   -> {type:'recognize', id, samples(Float32Array, 16 kHz)}   <- {type:'result', id, text}
 */
const CACHE = 'asr-v1'
const FILES = {
  js: 'sherpa-onnx-wasm-main-vad-asr.js',
  api: 'sherpa-onnx-asr.js',
  wasm: 'sherpa-onnx-wasm-main-vad-asr.wasm',
  data: 'sherpa-onnx-wasm-main-vad-asr.data',
}
let recognizer = null
let initPromise = null

async function getBytes(url, onProgress) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(url)
  if (hit) {
    const buf = await hit.arrayBuffer()
    onProgress?.(buf.byteLength, buf.byteLength)
    return buf
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`)
  const total = Number(res.headers.get('content-length')) || 0
  const reader = res.body.getReader()
  const chunks = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress?.(loaded, total)
  }
  const out = new Uint8Array(loaded)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.byteLength
  }
  await cache.put(url, new Response(out))
  return out.buffer
}

function fileExists(Module, name) {
  const len = Module.lengthBytesUTF8(name) + 1
  const p = Module._malloc(len)
  Module.stringToUTF8(name, p, len)
  const r = Module._SherpaOnnxFileExists(p)
  Module._free(p)
  return r === 1
}

function makeRecognizer(Module) {
  const modelConfig = { debug: 0, tokens: './tokens.txt', numThreads: 1 }
  if (fileExists(Module, 'sense-voice.onnx')) modelConfig.senseVoice = { model: './sense-voice.onnx', useInverseTextNormalization: 0 }
  else if (fileExists(Module, 'paraformer.onnx')) modelConfig.paraformer = { model: './paraformer.onnx' }
  else if (fileExists(Module, 'zipformer-ctc.onnx')) modelConfig.zipformerCtc = { model: './zipformer-ctc.onnx' }
  else if (fileExists(Module, 'transducer-encoder.onnx')) {
    modelConfig.transducer = { encoder: './transducer-encoder.onnx', decoder: './transducer-decoder.onnx', joiner: './transducer-joiner.onnx' }
    modelConfig.modelType = 'transducer'
  } else throw new Error('No supported model found in ASR package')
  // eslint-disable-next-line no-undef
  return new OfflineRecognizer({ modelConfig }, Module)
}

function init(base) {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const u = (f) => `${base.replace(/\/$/, '')}/${f}`
    const small = await Promise.all([getBytes(u(FILES.js)), getBytes(u(FILES.api)), getBytes(u(FILES.wasm))])
    let dataBuf = await getBytes(u(FILES.data), (loaded, total) => postMessage({ type: 'progress', loaded, total }))
    postMessage({ type: 'loading' })
    await new Promise((resolve, reject) => {
      self.Module = {
        wasmBinary: small[2],
        locateFile: (p) => p,
        getPreloadedPackage: () => {
          const b = dataBuf
          dataBuf = null // let GC reclaim our copy once the FS has it
          return b
        },
        print: () => {},
        printErr: (m) => console.warn('[asr]', m),
        onAbort: (e) => reject(new Error('ASR runtime aborted: ' + e)),
        onRuntimeInitialized: () => {
          try {
            recognizer = makeRecognizer(self.Module)
            resolve()
          } catch (e) {
            reject(e)
          }
        },
      }
      const blobUrl = (buf) => URL.createObjectURL(new Blob([buf], { type: 'text/javascript' }))
      importScripts(blobUrl(small[1]), blobUrl(small[0]))
    })
  })()
  initPromise.catch(() => (initPromise = null))
  return initPromise
}

self.onmessage = async (e) => {
  const msg = e.data
  try {
    if (msg.type === 'init') {
      await init(msg.base)
      postMessage({ type: 'ready' })
    } else if (msg.type === 'recognize') {
      if (!recognizer) throw new Error('ASR not initialised')
      const stream = recognizer.createStream()
      stream.acceptWaveform(16000, msg.samples)
      recognizer.decode(stream)
      const text = recognizer.getResult(stream).text || ''
      stream.free()
      postMessage({ type: 'result', id: msg.id, text })
    }
  } catch (err) {
    postMessage({ type: 'error', id: msg.id, message: String(err && err.message ? err.message : err) })
  }
}
