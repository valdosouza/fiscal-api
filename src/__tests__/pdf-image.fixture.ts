// Fábrica de imagens do teste da porta de imagem (FAMILIA.E5.P8): tudo montado em memória, nenhum arquivo do repositório. PNG com `zlib` e CRC
// próprio; JPEG por segmentos escritos à mão (a estrutura é o que a leitura confere; os dados da varredura são bytes qualquer sem FF).
import zlib from 'zlib'

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
  return t
})()
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (const v of b) c = TABLE[(c ^ v) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
export const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export function ihdr(w: number, h: number, o: { depth?: number; color?: number; interlace?: number } = {}): Buffer {
  const d = Buffer.alloc(13)
  d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4)
  d[8] = o.depth ?? 8; d[9] = o.color ?? 2; d[10] = 0; d[11] = 0; d[12] = o.interlace ?? 0
  return d
}
const CH: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
/** Linhas cruas (filtro 0 + pixels) para a largura, altura e tipo de cor. */
export function rawRows(w: number, h: number, color = 2, fill = 0x7f): Buffer {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * CH[color], fill)])
  return Buffer.concat(Array.from({ length: h }, () => row))
}
export interface PngOptions { color?: number; depth?: number; interlace?: number; extra?: Buffer[]; plte?: Buffer; trns?: Buffer; idat?: Buffer; trailing?: Buffer; noIend?: boolean }
export function makePng(w: number, h: number, o: PngOptions = {}): Buffer {
  const color = o.color ?? 2
  const idat = o.idat ?? zlib.deflateSync(rawRows(w, h, color))
  return Buffer.concat([
    PNG_SIG, pngChunk('IHDR', ihdr(w, h, { color, depth: o.depth, interlace: o.interlace })),
    ...(o.plte ? [pngChunk('PLTE', o.plte)] : color === 3 ? [pngChunk('PLTE', Buffer.from([255, 0, 0, 0, 255, 0]))] : []),
    ...(o.trns ? [pngChunk('tRNS', o.trns)] : []),
    ...(o.extra ?? []),
    pngChunk('IDAT', idat), ...(o.noIend ? [] : [pngChunk('IEND', Buffer.alloc(0))]), ...(o.trailing ? [o.trailing] : []),
  ])
}
/** Tamanho de arquivo exato: enche com um bloco opcional (tEXt) até `size` bytes. */
export function padPng(w: number, h: number, size: number): Buffer {
  const base = makePng(w, h)
  const fill = size - base.length - 12
  if (fill < 0) throw new Error('base maior que o alvo')
  const png = makePng(w, h, { extra: [pngChunk('tEXt', Buffer.alloc(fill, 0x41))] })
  if (png.length !== size) throw new Error(`padPng: ${png.length} != ${size}`)
  return png
}

export const seg = (marker: number, body: Buffer): Buffer => {
  const h = Buffer.alloc(4); h[0] = 0xff; h[1] = marker; h.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([h, body])
}
export interface JpegOptions { sof?: number; components?: number; precision?: number; app?: Buffer[]; trailing?: Buffer; noEoi?: boolean; scan?: Buffer; twoScans?: boolean; zeroHeight?: boolean }
export function makeJpeg(w: number, h: number, o: JpegOptions = {}): Buffer {
  const n = o.components ?? 3
  const sof = Buffer.alloc(6 + 3 * n)
  sof[0] = o.precision ?? 8; sof.writeUInt16BE(o.zeroHeight ? 0 : h, 1); sof.writeUInt16BE(w, 3); sof[5] = n
  for (let i = 0; i < n; i++) { sof[6 + 3 * i] = i + 1; sof[7 + 3 * i] = 0x11; sof[8 + 3 * i] = 0 }
  const sos = Buffer.alloc(1 + 2 * n + 3); sos[0] = n
  for (let i = 0; i < n; i++) { sos[1 + 2 * i] = i + 1; sos[2 + 2 * i] = 0 }
  const scan = o.scan ?? Buffer.alloc(60, 0x11)
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), ...(o.app ?? []),
    seg(0xdb, Buffer.alloc(65, 1)), seg(o.sof ?? 0xc0, sof), seg(0xc4, Buffer.concat([Buffer.from([0]), Buffer.alloc(16, 0)])),
    seg(0xda, sos), scan, ...(o.twoScans ? [seg(0xda, sos), scan] : []),
    ...(o.noEoi ? [] : [Buffer.from([0xff, 0xd9])]), ...(o.trailing ? [o.trailing] : []),
  ])
}
