/**
 * Cofre INTERNO dos bytes reconstruídos das imagens da base (FAMILIA.E5.P8, gates socrático e adversarial: `imageBytesOf` saía na superfície
 * `fiscal-api/pdf` e devolvia o Buffer canônico — a família podia trocar os bytes depois de `readImage`). Este módulo NÃO é reexportado por
 * `pdf.ts` (a cerca `pdf-cerca.test.ts` confere a lista da superfície); só `image.ts` guarda e só `draw.ts` lê, e quem lê leva uma CÓPIA.
 */
const CANON = new WeakMap<object, Buffer>()

export function storeImageBytes(image: object, bytes: Buffer): void {
  CANON.set(image, bytes)
}

/** Os bytes reconstruídos de uma imagem lida por `readImage`, ou null (objeto forjado). Devolve cópia: o original nunca sai deste módulo. */
export function imageBytesOf(image: unknown): Buffer | null {
  const own = image && typeof image === 'object' ? CANON.get(image) : undefined
  return own ? Buffer.from(own) : null
}
