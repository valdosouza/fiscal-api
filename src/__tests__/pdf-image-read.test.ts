/// <reference types="jest" />
// FAMILIA.E5.P8 (D-NE241): a leitura da imagem — PNG e JPEG lidos e RECONSTRUÍDOS com lista branca, os limites em n e n+1, e o ataque por imagem
// (bomba de decompressão, cabeçalho que mente, formato falso, bytes depois do fim, metadado). Nada é arquivo do repositório (fixture em memória).
import zlib from 'zlib'
import { readImage, IMAGE_LIMITS } from '../pdf'
import { imageBytesOf } from '../pdf/image-store'
import { makePng, makeJpeg, padPng, pngChunk, rawRows, seg } from './pdf-image.fixture'

const refuses = (b: Uint8Array, part: string) => {
  expect(() => readImage(b)).toThrow(RangeError)
  expect(() => readImage(b)).toThrow(part)
}

describe('P8 — readImage PNG', () => {
  it.each([0, 2, 3, 6])('lê o PNG 8 bits de tipo de cor %i e o devolve congelado com as medidas', color => {
    const img = readImage(makePng(10, 4, { color }))
    expect(img).toEqual({ format: 'png', widthPx: 10, heightPx: 4 })
    expect(Object.isFrozen(img)).toBe(true)
    expect([...imageBytesOf(img)!.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
  it('reconstrói: tEXt, eXIf e blocos opcionais somem; o resultado relido é igual a ele mesmo', () => {
    const dirty = makePng(6, 6, { extra: [pngChunk('tEXt', Buffer.from('Software\0segredo')), pngChunk('eXIf', Buffer.from('EXIF')), pngChunk('gAMA', Buffer.alloc(4))] })
    const img = readImage(dirty)
    const out = imageBytesOf(img)!
    for (const t of ['segredo', 'eXIf', 'tEXt', 'gAMA']) expect(out.includes(Buffer.from(t))).toBe(false)
    expect(readImage(out)).toEqual(img)
    expect(imageBytesOf(readImage(out))!.equals(out)).toBe(true)
  })
  it('paleta com transparência válida fica; tRNS fora de paleta, longo demais ou com paleta de 256 cores é recusado; paleta em PNG cinza é recusada', () => {
    const ok = readImage(makePng(4, 4, { color: 3, trns: Buffer.from([128]) }))
    expect(imageBytesOf(ok)!.includes(Buffer.from('tRNS'))).toBe(true)
    refuses(makePng(4, 4, { color: 3, trns: Buffer.from([1, 2, 3]) }), 'transparência inválida')
    refuses(makePng(4, 4, { color: 0, trns: Buffer.from([0, 255]) }), 'só em paleta')       // gate adversarial M2: o png-js lê o byte alto da amostra
    refuses(makePng(4, 4, { color: 2, trns: Buffer.from([0, 255, 0, 255, 0, 255]) }), 'só em paleta')
    refuses(makePng(4, 4, { color: 6, trns: Buffer.from([1, 2]) }), 'só em paleta')
    refuses(makePng(4, 4, { color: 3, plte: Buffer.alloc(768, 7), trns: Buffer.from([0]) }), '256 entradas')   // L1: tRNS curto em paleta cheia
    expect(readImage(makePng(4, 4, { color: 3, plte: Buffer.alloc(768, 7), trns: Buffer.alloc(256, 200) })).widthPx).toBe(4)   // tRNS inteiro (pngquant) passa
    expect(readImage(makePng(4, 4, { color: 3, plte: Buffer.alloc(765, 7) })).widthPx).toBe(4)
    refuses(makePng(4, 4, { color: 0, plte: Buffer.from([1, 2, 3]) }), 'cinza com paleta')
    expect(readImage(makePng(4, 4, { color: 2, plte: Buffer.from([1, 2, 3]) })).widthPx).toBe(4)   // sugerida em RGB: aceita e descartada
  })
  it('M3: bytes escondidos DEPOIS do fim do fluxo zlib, dentro do IDAT, são recusados (o polyglot não sobrevive)', () => {
    const idat = Buffer.concat([zlib.deflateSync(rawRows(8, 8)), Buffer.from('PAYLOAD-ESCONDIDO-NO-IDAT')])
    refuses(makePng(8, 8, { idat }), 'bytes depois do fim do fluxo')
  })
  it('BOMBA: IDAT de poucos KB que inflaria centenas de MiB é recusado, sem inflar tudo', () => {
    const bomb = zlib.deflateSync(Buffer.alloc(200 * 1024 * 1024, 0), { level: 9 })
    expect(bomb.length).toBeLessThan(IMAGE_LIMITS.maxBytes)
    refuses(makePng(16, 16, { idat: bomb }), 'corrompidos ou maiores que o cabeçalho promete')
  })
  it('CABEÇALHO MENTIROSO: dados menores ou maiores que IHDR×linha, ou lixo, são recusados', () => {
    refuses(makePng(16, 16, { idat: zlib.deflateSync(rawRows(16, 8)) }), 'menores que o cabeçalho promete')
    refuses(makePng(16, 16, { idat: zlib.deflateSync(rawRows(16, 17)) }), 'corrompidos ou maiores')
    refuses(makePng(16, 16, { idat: Buffer.from('isto não é zlib de verdade, é só lixo mesmo') }), 'corrompidos')
  })
  it('filtro de linha inválido é recusado', () => {
    const raw = rawRows(8, 8); raw[0] = 9
    refuses(makePng(8, 8, { idat: zlib.deflateSync(raw) }), 'filtro de linha inválido')
  })
  it('recusas de forma: 16 bits, entrelaçado, tipo 4, sem IEND, bytes depois do IEND, bloco obrigatório desconhecido, soma errada, dimensão zero', () => {
    refuses(makePng(8, 8, { depth: 16 }), '8 bits')
    refuses(makePng(8, 8, { interlace: 1 }), 'entrelaçado')
    refuses(makePng(8, 8, { color: 4 }), 'tipo de cor')
    refuses(makePng(8, 8, { noIend: true, extra: [pngChunk('tEXt', Buffer.alloc(20, 65))] }), 'sem IEND')
    refuses(makePng(8, 8, { trailing: Buffer.from('MZ-binario-escondido-depois-do-fim') }), 'bytes depois do fim')
    refuses(makePng(8, 8, { extra: [pngChunk('ZZZZ', Buffer.alloc(2))] }), 'obrigatório desconhecido')
    const bad = makePng(8, 8); bad[bad.length - 20] ^= 0xff
    refuses(bad, 'soma de verificação')
    const zero = Buffer.concat([makePng(8, 8).subarray(0, 8), pngChunk('IHDR', Buffer.alloc(13, 0)), pngChunk('IDAT', Buffer.alloc(40)), pngChunk('IEND', Buffer.alloc(0))])
    refuses(zero, 'dimensão zero')
  })
  it('PNG truncado em qualquer ponto é recusado, nunca estoura', () => {
    const full = makePng(12, 12)
    for (let cut = 67; cut < full.length; cut += 7) expect(() => readImage(full.subarray(0, cut))).toThrow(RangeError)
  })
  it('limites em n e n+1: bytes, lado, pixels, proporção, piso', () => {
    const L = IMAGE_LIMITS
    expect(readImage(padPng(8, 8, L.maxBytes)).widthPx).toBe(8)
    refuses(padPng(8, 8, L.maxBytes + 1), `acima de ${L.maxBytes} bytes`)
    expect(readImage(makePng(L.maxSidePx, 244, { color: 0 })).widthPx).toBe(L.maxSidePx)
    refuses(makePng(L.maxSidePx + 1, 244, { color: 0 }), `lado acima de ${L.maxSidePx}`)
    expect(readImage(makePng(1000, 1000, { color: 0 })).heightPx).toBe(1000)
    refuses(makePng(1000, 1001, { color: 0 }), `mais de ${L.maxPixels} pixels`)
    expect(readImage(makePng(320, 10)).widthPx).toBe(320)
    refuses(makePng(321, 10), 'proporção além de 1:32')
    refuses(makePng(10, 321), 'proporção além de 1:32')
    const gray1 = makePng(1, 1, { color: 0 })
    expect(gray1.length).toBeLessThanOrEqual(L.minBytes)
    if (gray1.length === L.minBytes) expect(readImage(gray1).widthPx).toBe(1)               // o PNG válido mínimo passa no piso
    const tiny = Buffer.alloc(L.minBytes - 1, 1)
    refuses(tiny, 'pequeno demais')
    refuses(Buffer.alloc(0), 'pequeno demais')
  })
})

describe('P8 — readImage JPEG', () => {
  it.each([1, 3])('lê o JPEG baseline de %i componente(s) e o reconstrói sem APPn nem comentário', n => {
    const dirty = makeJpeg(30, 10, { components: n, app: [seg(0xe1, Buffer.from('Exif\0\0orientacao+GPS-secreto')), seg(0xfe, Buffer.from('comentario secreto')), seg(0xe0, Buffer.from('JFIF\0'))] })
    const img = readImage(dirty)
    expect(img).toEqual({ format: 'jpeg', widthPx: 30, heightPx: 10 })
    const out = imageBytesOf(img)!
    expect(out.includes(Buffer.from('secreto'))).toBe(false)
    expect(out.includes(Buffer.from('Exif'))).toBe(false)
    expect(readImage(out)).toEqual(img)
    expect(imageBytesOf(readImage(out))!.equals(out)).toBe(true)
  })
  it('aceita SOF1 (baseline estendido) e byte preenchido FF00 e reinícios na varredura', () => {
    expect(readImage(makeJpeg(30, 10, { sof: 0xc1, scan: Buffer.from([0x11, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33, ...new Array(55).fill(0x44)]) })).widthPx).toBe(30)
  })
  it.each([[0xc2, 'progressivo'], [0xc3, 'progressivo'], [0xc9, 'progressivo'], [0xcf, 'progressivo']])('recusa o quadro %i (só baseline)', (sof, part) => {
    refuses(makeJpeg(30, 10, { sof }), part)
  })
  it('recusa CMYK (4 componentes), 12 bits, altura zero (DNL), sem EOI, bytes depois do EOI, segunda varredura, Adobe RGB sem conversão', () => {
    refuses(makeJpeg(30, 10, { components: 4 }), 'CMYK')
    refuses(makeJpeg(30, 10, { precision: 12 }), '8 bits')
    refuses(makeJpeg(30, 10, { zeroHeight: true }), 'dimensão zero')
    refuses(makeJpeg(30, 10, { noEoi: true }), 'sem fim')
    refuses(makeJpeg(30, 10, { trailing: Buffer.from('MZ-escondido') }), 'sem fim')
    const withEoiThenTrail = Buffer.concat([makeJpeg(30, 10), Buffer.from([0xff, 0xd9])])
    expect(() => readImage(withEoiThenTrail)).toThrow(RangeError)
    refuses(makeJpeg(30, 10, { twoScans: true }), 'mais de uma varredura')
    const adobe = Buffer.concat([Buffer.from('Adobe'), Buffer.from([0, 100, 0, 0, 0, 0, 0])])
    refuses(makeJpeg(30, 10, { app: [seg(0xee, adobe)] }), 'Adobe')
  })
  it('L2: DQT com sobra, DHT com sobra e DRI com tamanho errado são recusados (nenhum byte livre dentro de segmento)', () => {
    const good = makeJpeg(30, 10)
    const patch = (marker: number, extra: Buffer): Buffer => {
      const at = good.indexOf(Buffer.from([0xff, marker]))
      const len = good.readUInt16BE(at + 2)
      const out = Buffer.concat([good.subarray(0, at + 2 + len), extra, good.subarray(at + 2 + len)])
      out.writeUInt16BE(len + extra.length, at + 2)
      return out
    }
    refuses(patch(0xdb, Buffer.from('lixo-livre')), 'quantização inválida')
    refuses(patch(0xc4, Buffer.from('lixo-livre')), 'Huffman inválida')
    refuses(Buffer.concat([good.subarray(0, 2), seg(0xdd, Buffer.from([0, 1, 2])), good.subarray(2)]), 'reinício')
  })
  it('JPEG truncado em qualquer ponto é recusado, nunca estoura', () => {
    const full = makeJpeg(30, 10)
    for (let cut = 67; cut < full.length; cut += 5) expect(() => readImage(full.subarray(0, cut))).toThrow(RangeError)
  })
  it('limites do JPEG: lado, pixels e proporção como no PNG', () => {
    expect(readImage(makeJpeg(4096, 244)).widthPx).toBe(4096)
    refuses(makeJpeg(4097, 244), 'lado acima de')
    refuses(makeJpeg(1000, 1001), `mais de ${IMAGE_LIMITS.maxPixels} pixels`)
    refuses(makeJpeg(321, 10), 'proporção além de 1:32')
  })
})

describe('P8 — readImage: formato e entrada', () => {
  it('assinatura PNG com corpo JPEG (e o contrário) é recusada; GIF, SVG, WebP e texto não passam', () => {
    refuses(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), makeJpeg(30, 10)]), 'PNG')
    expect(() => readImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), makePng(8, 8)]))).toThrow(RangeError)
    refuses(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(80)]), 'formato não aceito')
    refuses(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>'.padEnd(100)), 'formato não aceito')
    refuses(Buffer.concat([Buffer.from('RIFF....WEBPVP8 '), Buffer.alloc(80)]), 'formato não aceito')
  })
  it('só bytes: caminho, URL, data: e ArrayBuffer não entram', () => {
    for (const bad of ['C:/logo.png', 'https://x/logo.png', 'data:image/png;base64,AAAA', new ArrayBuffer(100), null, undefined, 42, { length: 100 }]) {
      expect(() => readImage(bad as unknown as Uint8Array)).toThrow('nunca caminho nem URL')
    }
  })
  it('os bytes do chamador são copiados: mudar o original depois da leitura não muda a imagem', () => {
    const src = Uint8Array.from(makePng(6, 6))
    const img = readImage(src)
    const before = Buffer.from(imageBytesOf(img)!)
    src.fill(0)
    expect(imageBytesOf(img)!.equals(before)).toBe(true)
  })
  it('H1: a superfície `fiscal-api/pdf` NÃO exporta o cofre dos bytes, e o cofre devolve cópia (alterar o que ele devolve não muda a imagem)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const surface = require('../pdf') as Record<string, unknown>
    expect(Object.keys(surface)).toEqual(expect.arrayContaining(['readImage', 'drawImage', 'IMAGE_LIMITS']))
    expect('imageBytesOf' in surface).toBe(false)
    expect('storeImageBytes' in surface).toBe(false)
    const img = readImage(makePng(6, 6))
    const copy = imageBytesOf(img)!
    copy.fill(0)
    expect(imageBytesOf(img)!.equals(copy)).toBe(false)
    expect(imageBytesOf(img)![0]).toBe(0x89)
  })
  it('L4: um Proxy de Uint8Array que explode ao ser lido vira RangeError da base, não TypeError', () => {
    const evil = new Proxy(new Uint8Array(100), { get(t, k) { if (k === 'length') return 100; throw new TypeError('boom') } })
    expect(() => readImage(evil)).toThrow(RangeError)
  })
  it('imageBytesOf só abre a imagem que saiu de readImage (objeto igual feito à mão não vale)', () => {
    const img = readImage(makePng(6, 6))
    expect(imageBytesOf({ ...img })).toBeNull()
    expect(imageBytesOf(Object.create(img))).toBeNull()
    expect(imageBytesOf(null)).toBeNull()
  })
})
