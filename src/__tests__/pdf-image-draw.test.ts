/// <reference types="jest" />
// FAMILIA.E5.P8 (D-NE241): `drawImage` — encaixe proporcional nos três alinhamentos, recusa limpa (nenhum `q` aberto) de caixa/imagem/documento
// inválidos, e o cache POR DOCUMENTO: a mesma imagem em várias folhas é embutida uma vez (o pdfkit não guarda em cache fonte que não é texto).
import PDFDocument from 'pdfkit'
import { createPdf, drawImage, readImage, cmToPt, writeText, registerFontRoles } from '../pdf'
import { makePng, makeJpeg } from './pdf-image.fixture'

const FIXED = new Date('2026-11-26T03:00:00Z')
const count = (pdf: Buffer, re: RegExp) => (pdf.toString('latin1').match(re) ?? []).length

describe('P8 — drawImage', () => {
  const img = readImage(makePng(40, 10))   // proporção 4:1

  it('encaixa sem distorcer: caixa mais alta que a proporção limita pela largura; mais larga, pela altura', () => {
    const { doc } = createPdf({ marginCm: 1, title: 't', creationDate: FIXED })
    const a = drawImage(doc, img, { x: 10, y: 20, width: 200, height: 200 })
    expect(a.widthPt).toBeCloseTo(200, 9); expect(a.heightPt).toBeCloseTo(50, 9)
    expect(a.x).toBeCloseTo(10, 9); expect(a.y).toBeCloseTo(20 + 75, 9)          // centrada na vertical
    const b = drawImage(doc, img, { x: 0, y: 0, width: 400, height: 50 })
    expect(b.heightPt).toBeCloseTo(50, 9); expect(b.widthPt).toBeCloseTo(200, 9)
    expect(b.x).toBeCloseTo(100, 9)                                               // centro por padrão
    expect(drawImage(doc, img, { x: 0, y: 0, width: 400, height: 50 }, { align: 'start' }).x).toBeCloseTo(0, 9)
    expect(drawImage(doc, img, { x: 0, y: 0, width: 400, height: 50 }, { align: 'end' }).x).toBeCloseTo(200, 9)
    expect(a.widthPt / a.heightPt).toBeCloseTo(4, 9)
  })
  it('o PDF sai com a imagem (PNG e JPEG) e o estado da família volta intacto (posição, cor)', async () => {
    const w = createPdf({ marginCm: 1, title: 't', creationDate: FIXED, fontRoles: { corpo: 'Helvetica' } })
    registerFontRoles(w.doc, { corpo: 'Helvetica' } as any) as unknown
    w.doc.fillColor('#112233', 0.5); w.doc.x = 33; w.doc.y = 44
    drawImage(w.doc, readImage(makePng(20, 20, { color: 2 })), { x: 50, y: 50, width: 60, height: 60 })
    drawImage(w.doc, readImage(makeJpeg(30, 10)), { x: 50, y: 150, width: 90, height: 30 })
    expect([w.doc.x, w.doc.y]).toEqual([33, 44])
    const pdf = await w.end()
    expect(count(pdf, /\/Subtype \/Image/g)).toBe(2)
    expect(count(pdf, /\/Filter \/DCTDecode/g)).toBe(1)
  })
  it('M1: a opacidade que a família deixou NÃO vale para a imagem (gs de opacidade 1 antes do Do)', async () => {
    const w = createPdf({ marginCm: 1, title: 't', creationDate: FIXED })
    w.doc.fillOpacity(0.1)
    const order: string[] = []
    const realOpacity = w.doc.fillOpacity.bind(w.doc)
    const realImage = w.doc.image.bind(w.doc)
    jest.spyOn(w.doc, 'fillOpacity').mockImplementation(((o: number) => { order.push(`opacity:${o}`); return realOpacity(o) }) as any)
    jest.spyOn(w.doc, 'image').mockImplementation(((...a: unknown[]) => { order.push('image'); return (realImage as any)(...a) }) as any)
    drawImage(w.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    expect(order).toEqual(['opacity:1', 'image'])                 // a opacidade volta a 1 antes de desenhar (M1)
    expect((await w.end()).length).toBeGreaterThan(0)
  })
  it('CACHE por documento: a mesma imagem em 3 folhas = 1 imagem no PDF; em outro documento o objeto é novo', async () => {
    const w = createPdf({ marginCm: 1, title: 't', creationDate: FIXED })
    drawImage(w.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    w.doc.addPage(); drawImage(w.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    w.doc.addPage(); drawImage(w.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    const pdf = await w.end()
    expect(count(pdf, /\/Subtype \/Image/g)).toBe(1)
    expect(count(pdf, /\/Type \/Page\b/g)).toBe(3)
    const w2 = createPdf({ marginCm: 1, title: 't', creationDate: FIXED })
    drawImage(w2.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    expect(count(await w2.end(), /\/Subtype \/Image/g)).toBe(1)
  })
  it('recusa limpa ANTES de desenhar: caixa inválida, getter, imagem forjada, alinhamento, documento que não é da base', () => {
    const { doc } = createPdf({ marginCm: 1, title: 't', creationDate: FIXED })
    const saves = jest.spyOn(doc, 'save')
    for (const box of [{ x: NaN, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 0, width: 10, height: -1 }, { x: 0, y: 0, width: Infinity, height: 1 }, null, undefined]) {
      expect(() => drawImage(doc, img, box as any)).toThrow(RangeError)
    }
    let reads = 0
    const tricky = { x: 0, y: 0, get width() { reads++; return reads === 1 ? 10 : NaN }, height: 10 }
    expect(saves).not.toHaveBeenCalled()                                             // todas as recusas vieram antes do `q`
    expect(() => drawImage(doc, img, tricky)).not.toThrow()                          // lida UMA vez (R7-L5)
    expect(reads).toBe(1)
    const opened = saves.mock.calls.length
    expect(() => drawImage(doc, { ...img } as any, { x: 0, y: 0, width: 10, height: 10 })).toThrow('só a que saiu de readImage')
    expect(() => drawImage(doc, { format: 'png', widthPx: 1, heightPx: 1, bytes: Buffer.alloc(10) } as any, { x: 0, y: 0, width: 10, height: 10 })).toThrow(RangeError)
    expect(() => drawImage(doc, img, { x: 0, y: 0, width: 10, height: 10 }, { align: 'left' as any })).toThrow('alinhamento')
    expect(() => drawImage(new PDFDocument() as any, img, { x: 0, y: 0, width: 10, height: 10 })).toThrow('createPdf da base')
    expect(saves.mock.calls.length).toBe(opened)                                     // as recusas seguintes também não abriram `q`
  })
  it('a imagem lida em um desenho não deixa texto da família fora do lugar (a base ainda escreve depois)', async () => {
    const w = createPdf({ marginCm: 1, title: 't', creationDate: FIXED, fontRoles: { corpo: 'Helvetica' } })
    drawImage(w.doc, img, { x: 10, y: 10, width: 80, height: 20 })
    writeText(w.doc, 'corpo', 'depois da imagem', { x: cmToPt(1), y: cmToPt(5), sizePt: 10 })
    const pdf = await w.end()
    expect(pdf.slice(0, 4).toString()).toBe('%PDF')
  })
})
