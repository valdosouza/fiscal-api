/**
 * PORTA DE LEITURA DE IMAGEM da base de PDF (FAMILIA.E5.P8 — D-NE241, D-NE51, D-NE262). A imagem entra como BYTES e sai como `PdfImage`: um
 * objeto da base que só `readImage` fabrica e que `drawImage` aceita. Nunca caminho, URL nem `data:` (o pdfkit lê arquivo e rede a partir de
 * texto). A base é cega a papel: não sabe que a imagem é um logotipo.
 *
 * Em vez de só VALIDAR, a leitura RECONSTRÓI o arquivo com lista branca (S3 da ficha): o PNG leva só IHDR, PLTE, tRNS, IDAT (juntos) e IEND; o
 * JPEG leva só os segmentos de quantização, Huffman, reinício, quadro (SOF0/SOF1) e varredura, sem APPn nem comentário, e o EOI. Metadado,
 * polyglot e bytes depois do fim morrem por construção. Consequência registrada: a orientação EXIF do JPEG (que o pdfkit aplicaria) é descartada.
 *
 * Defesa contra bomba de decompressão: o IDAT do PNG é inflado AQUI, com teto igual ao tamanho exato que o IHDR promete (altura × (1 + bytes da
 * linha)); o pdfkit (`png-js`) infla sem teto e só recebe PNG já provado pequeno. Limites TÉCNICOS do produto (grau N — a norma não os traz).
 * Tudo falha com `RangeError` em português, ANTES de qualquer desenho.
 */
import zlib from 'zlib'
import { storeImageBytes } from './image-store'

/** Limites técnicos (cada um testado em n e n+1). */
export const IMAGE_LIMITS = Object.freeze({
  minBytes: 67,
  maxBytes: 512 * 1024,
  maxSidePx: 4096,
  maxPixels: 1_000_000,
  /** O lado maior pode ser até 32× o menor. */
  maxAspect: 32,
})

export type PdfImageFormat = 'png' | 'jpeg'
/** A imagem lida: só a base a fabrica (`readImage`). Os bytes reconstruídos ficam no cofre interno (`image-store.ts`, fora da superfície). */
export interface PdfImage {
  readonly format: PdfImageFormat
  readonly widthPx: number
  readonly heightPx: number
}

const fail = (why: string): never => { throw new RangeError(`base de PDF: imagem recusada — ${why}`) }

function checkSize(widthPx: number, heightPx: number): void {
  const L = IMAGE_LIMITS
  if (!(widthPx >= 1 && heightPx >= 1)) fail('dimensão zero')
  if (widthPx > L.maxSidePx || heightPx > L.maxSidePx) fail(`lado acima de ${L.maxSidePx} px`)
  if (widthPx * heightPx > L.maxPixels) fail(`mais de ${L.maxPixels} pixels`)
  if (Math.max(widthPx, heightPx) > L.maxAspect * Math.min(widthPx, heightPx)) fail(`proporção além de 1:${L.maxAspect}`)
}

// ---- CRC-32 (PNG) ----------------------------------------------------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const CHANNELS: Readonly<Record<number, number>> = Object.freeze({ 0: 1, 2: 3, 3: 1, 6: 4 })

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

function readPng(b: Buffer): { image: Omit<PdfImage, never>; bytes: Buffer } {
  let pos = 8
  let header: Buffer | null = null
  let palette = null as Buffer | null
  let trns = null as Buffer | null
  const idat: Buffer[] = []
  let idatClosed = false
  let ended = false
  let colorType = -1
  let width = 0
  let height = 0
  while (pos < b.length) {
    if (ended) fail('bytes depois do fim do PNG')
    if (pos + 12 > b.length) fail('PNG truncado')
    const len = b.readUInt32BE(pos)
    if (len > b.length) fail('PNG com bloco maior que o arquivo')
    const type = b.toString('latin1', pos + 4, pos + 8)
    if (pos + 12 + len > b.length) fail('PNG truncado')
    const data = b.subarray(pos + 8, pos + 8 + len)
    if (crc32(b.subarray(pos + 4, pos + 8 + len)) !== b.readUInt32BE(pos + 8 + len)) fail('PNG com soma de verificação errada')
    pos += 12 + len
    if (!header) {
      if (type !== 'IHDR' || len !== 13) fail('PNG sem cabeçalho IHDR válido na frente')
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
      checkSize(width, height)
      if (data[8] !== 8) fail('PNG só com 8 bits por canal')
      if (!(colorType in CHANNELS)) fail('PNG com tipo de cor não aceito (só cinza, RGB, paleta e RGBA)')
      if (data[10] !== 0 || data[11] !== 0) fail('PNG com compressão ou filtro desconhecido')
      if (data[12] !== 0) fail('PNG entrelaçado não é aceito')
      header = Buffer.from(data)
      continue
    }
    if (type === 'IHDR') fail('PNG com dois cabeçalhos')
    if (type === 'IDAT') {
      if (idatClosed) fail('PNG com dados de imagem separados por outro bloco')
      idat.push(Buffer.from(data))
    } else {
      if (idat.length) idatClosed = true
      if (type === 'IEND') {
        if (len !== 0) fail('PNG com fim inválido')
        ended = true
      } else if (type === 'PLTE') {
        if (idat.length || palette) fail('PNG com paleta fora de lugar')
        if (len === 0 || len % 3 !== 0 || len > 768) fail('PNG com paleta inválida')
        if (colorType === 0) fail('PNG cinza com paleta (o padrão proíbe)')
        if (colorType === 3) palette = Buffer.from(data)
      } else if (type === 'tRNS') {
        if (idat.length || trns) fail('PNG com transparência fora de lugar')
        if (colorType !== 3) fail('PNG com transparência por cor (tRNS) só em paleta: o pdfkit a lê errado em cinza e RGB')
        const entries = palette ? palette.length / 3 : 0
        // o png-js só completa o alfa até a penúltima entrada: tRNS curto numa paleta de 256 cores deixa o índice 255 transparente (L1); tRNS inteiro (saída típica do pngquant) é lido certo
        const ok = palette !== null && len >= 1 && len <= entries && (entries < 256 || len === 256)
        if (!ok) fail('PNG com transparência inválida (numa paleta de 256 cores o tRNS tem de ter as 256 entradas)')
        trns = Buffer.from(data)
      } else if (!(type.charCodeAt(0) & 0x20)) {
        fail(`PNG com bloco obrigatório desconhecido (${/^[A-Za-z]{4}$/.test(type) ? type : '????'})`)
      }
      // blocos opcionais (texto, EXIF, cor, tempo…) são descartados
    }
  }
  if (!header || !ended) fail('PNG sem IEND')
  if (!idat.length) fail('PNG sem dados de imagem')
  if (colorType === 3 && !palette) fail('PNG de paleta sem paleta')
  const bytesPerPixel = CHANNELS[colorType]
  const rowBytes = 1 + width * bytesPerPixel
  const expected = rowBytes * height
  const packed = Buffer.concat(idat)
  let raw: Buffer
  try {
    const inflated = zlib.inflateSync(packed, { maxOutputLength: expected, info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
    raw = inflated.buffer
    if (inflated.engine.bytesWritten !== packed.length) fail('bytes depois do fim do fluxo comprimido do PNG')
  } catch (e) {
    if (e instanceof RangeError && /bytes depois do fim/.test(e.message)) throw e
    return fail('dados do PNG corrompidos ou maiores que o cabeçalho promete')
  }
  if (raw.length !== expected) fail('dados do PNG menores que o cabeçalho promete')
  for (let r = 0; r < height; r++) if (raw[r * rowBytes] > 4) fail('PNG com filtro de linha inválido')
  const bytes = Buffer.concat([
    Buffer.from(PNG_SIGNATURE), chunk('IHDR', header as Buffer),
    ...(palette ? [chunk('PLTE', palette as Buffer)] : []), ...(trns ? [chunk('tRNS', trns as Buffer)] : []),
    chunk('IDAT', packed), chunk('IEND', Buffer.alloc(0)),
  ])
  return { image: { format: 'png', widthPx: width, heightPx: height }, bytes }
}

// ---- JPEG ------------------------------------------------------------------------------------------------------------------------------
const KEPT_SEGMENTS: readonly number[] = [0xdb, 0xc4, 0xdd]   // DQT, DHT, DRI
const BASELINE_SOF: readonly number[] = [0xc0, 0xc1]
const OTHER_SOF: readonly number[] = [0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]

/** DQT: tabelas inteiras (65 bytes de 8 bits, 129 de 16), sem sobra — nenhum byte livre dentro do segmento. */
function checkQuantization(body: Buffer): void {
  let i = 0
  while (i < body.length) {
    const size = (body[i] >> 4) === 0 ? 65 : (body[i] >> 4) === 1 ? 129 : 0
    if (!size || i + size > body.length) fail('JPEG com tabela de quantização inválida')
    i += size
  }
}
/** DHT: tabelas de 17 bytes + a soma das contagens, sem sobra. */
function checkHuffman(body: Buffer): void {
  let i = 0
  while (i < body.length) {
    if (i + 17 > body.length) fail('JPEG com tabela de Huffman inválida')
    let total = 0
    for (let k = 1; k <= 16; k++) total += body[i + k]
    if (total > 256 || i + 17 + total > body.length) fail('JPEG com tabela de Huffman inválida')
    i += 17 + total
  }
}

function readJpeg(b: Buffer): { image: PdfImage; bytes: Buffer } {
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) fail('JPEG sem fim (EOI) no fim do arquivo')
  const kept: Buffer[] = [Buffer.from([0xff, 0xd8])]
  let pos = 2
  let width = 0
  let height = 0
  let components = 0
  let adobeTransform: number | null = null
  let sos = false
  while (!sos) {
    if (pos + 4 > b.length || b[pos] !== 0xff) fail('JPEG com estrutura inválida')
    const marker = b[pos + 1]
    if (marker === 0x00 || marker === 0xff || marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) fail('JPEG com marcador fora de lugar')
    const len = b.readUInt16BE(pos + 2)
    if (len < 2 || pos + 2 + len > b.length) fail('JPEG truncado')
    const seg = b.subarray(pos, pos + 2 + len)
    const body = seg.subarray(4)
    if (OTHER_SOF.includes(marker)) fail('JPEG só baseline (progressivo, sem perdas e aritmético não são aceitos)')
    if (marker === 0xcc) fail('JPEG aritmético não é aceito')
    if (BASELINE_SOF.includes(marker)) {
      if (components) fail('JPEG com dois quadros')
      if (body.length < 6) fail('JPEG truncado')
      components = body[5]
      if (body[0] !== 8) fail('JPEG só com 8 bits')
      height = body.readUInt16BE(1)
      width = body.readUInt16BE(3)
      if (components !== 1 && components !== 3) fail('JPEG só com 1 ou 3 componentes (CMYK não é aceito)')
      if (body.length !== 6 + 3 * components) fail('JPEG com quadro inválido')
      checkSize(width, height)
      kept.push(Buffer.from(seg))
    } else if (marker === 0xda) {
      if (!components) fail('JPEG com varredura antes do quadro')
      kept.push(Buffer.from(seg))
      sos = true
    } else if (KEPT_SEGMENTS.includes(marker)) {
      if (marker === 0xdb) checkQuantization(body)
      else if (marker === 0xc4) checkHuffman(body)
      else if (body.length !== 2) fail('JPEG com intervalo de reinício inválido')
      kept.push(Buffer.from(seg))
    } else if (marker === 0xee && body.length >= 12 && body.toString('latin1', 0, 5) === 'Adobe') {
      adobeTransform = body[11]
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) {
      fail('JPEG com segmento não aceito')
    }
    pos += 2 + len
  }
  if (components === 3 && adobeTransform === 0) fail('JPEG RGB sem conversão de cor (Adobe) não é aceito')
  // dados da varredura: até o EOI, sem outro marcador (só byte preenchido FF00 e reinícios D0–D7)
  const start = pos
  let i = start
  for (;;) {
    if (i + 1 >= b.length) fail('JPEG sem fim (EOI)')
    if (b[i] !== 0xff) { i++; continue }
    const m = b[i + 1]
    if (m === 0x00 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue }
    if (m === 0xd9) break
    fail('JPEG com mais de uma varredura ou marcador inesperado')
  }
  if (i + 2 !== b.length) fail('bytes depois do fim (EOI) do JPEG')
  kept.push(Buffer.from(b.subarray(start, i)), Buffer.from([0xff, 0xd9]))
  return { image: { format: 'jpeg', widthPx: width, heightPx: height }, bytes: Buffer.concat(kept) }
}

/**
 * Lê e RECONSTRÓI a imagem (PNG ou JPEG baseline) com os limites de `IMAGE_LIMITS`. Os bytes de entrada são copiados UMA vez antes de qualquer
 * leitura (o `Uint8Array` do chamador pode mudar entre validar e desenhar — lição R7-L5). Devolve objeto congelado; a base é a única a abrir os bytes.
 */
export function readImage(input: Uint8Array): PdfImage {
  if (!(input instanceof Uint8Array)) throw new RangeError('base de PDF: imagem recusada — a entrada tem de ser bytes (Uint8Array), nunca caminho nem URL')
  if (input.length > IMAGE_LIMITS.maxBytes) fail(`arquivo acima de ${IMAGE_LIMITS.maxBytes} bytes`)
  let b: Buffer
  try { b = Buffer.from(input) } catch { return fail('bytes ilegíveis') }   // cópia: a partir daqui o chamador não influi
  if (b.length < IMAGE_LIMITS.minBytes) fail('arquivo pequeno demais para ser uma imagem')
  let read: { image: Omit<PdfImage, never>; bytes: Buffer }
  if (PNG_SIGNATURE.every((v, k) => b[k] === v)) read = readPng(b)
  else if (b[0] === 0xff && b[1] === 0xd8) read = readJpeg(b)
  else return fail('formato não aceito (só PNG e JPEG)')
  const image = Object.freeze({ format: read.image.format, widthPx: read.image.widthPx, heightPx: read.image.heightPx } as PdfImage)
  storeImageBytes(image, read.bytes)
  return image
}
