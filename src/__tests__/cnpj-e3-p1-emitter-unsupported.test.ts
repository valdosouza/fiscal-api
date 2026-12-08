/// <reference types="jest" />
// CNPJ.E3.P1 (frente do CNPJ alfanumérico, onda 1 — 2026-12-08): fixa o código FISCAL_EMITTER_UNSUPPORTED, o que sobrou do ramo `cnpj`
// depois do rebase sobre o `main` (D-CJ23, correção LOW dos gates da rodada 4). A nfse-api o devolve quando o documento JÁ autorizado tem
// chave que não traz o CNPJ do emitente (RF-NFS-16): corrigir o cadastro NÃO resolve, e por isso o código não pode se confundir com o
// FISCAL_EMITTER_INCOMPLETE nem mandar o usuário completar ou corrigir o cadastro. Nada de banco, nada de rede.
// Gates deste passo (2026-12-08): o texto é fixado pela FRASE inteira de cada fato — "não resolve" solto deixava passar um texto que
// mandasse completar o cadastro (adversarial, LOW) — e pelo escopo "só pessoa jurídica" (socrático, LOW).
import { ErrorCatalog, ErrorCodes } from '../errors/error-codes'
import * as nucleo from '../index'

describe('CNPJ.E3.P1 — código FISCAL_EMITTER_UNSUPPORTED (D-CJ23)', () => {
  const text = ErrorCatalog[ErrorCodes.FISCAL_EMITTER_UNSUPPORTED]

  it('o código existe e o valor é o próprio nome', () => {
    expect(ErrorCodes.FISCAL_EMITTER_UNSUPPORTED).toBe('FISCAL_EMITTER_UNSUPPORTED')
  })

  it('o texto não é o do FISCAL_EMITTER_INCOMPLETE', () => {
    expect(text).not.toBe(ErrorCatalog[ErrorCodes.FISCAL_EMITTER_INCOMPLETE])
  })

  it('o texto diz os três fatos: fora do suporte (só pessoa jurídica), corrigir o cadastro não resolve, a saída é o suporte', () => {
    expect(text).toMatch(/fora do suporte/)
    expect(text).toMatch(/só pessoa jurídica/)
    expect(text).toMatch(/corrigir o cadastro não resolve/)
    expect(text).toMatch(/consulte o suporte/)
  })

  it('o texto não manda completar nem corrigir o cadastro, nem ir ao Meu Estabelecimento', () => {
    expect(text).not.toMatch(/complete|corrija/i)
    expect(text).not.toMatch(/Meu Estabelecimento/)
  })

  it('sai pelo índice público do pacote, código e texto', () => {
    expect(nucleo.ErrorCodes.FISCAL_EMITTER_UNSUPPORTED).toBe('FISCAL_EMITTER_UNSUPPORTED')
    expect(nucleo.ErrorCatalog[nucleo.ErrorCodes.FISCAL_EMITTER_UNSUPPORTED]).toBe(text)
  })
})
