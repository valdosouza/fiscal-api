/// <reference types="jest" />
// fiscal-api:FAMILIA.E5.P9 (PM-14, D-NE301, D-NE304, D-NE305; contrato `NFE-API#9`, data só no 102 pela `NFE-API#6`): o leitor das faixas
// INUTILIZADAS que o fisco aceitou (102 ou 563), irmão do das faixas retiradas, que não muda. Eixos obrigatórios, mapa estrito (só o que
// tem grau T no parecer do `fiscal-tributacao` de 2026-12-05 — RF-NFE-81, RF-NFE-44) e a sonda do boot que não tolera a view ausente. Puro.
import fs from 'fs'
import path from 'path'
import {
  VOIDED_RANGES_VIEW, voidedRangesSelect, voidedRangesQuery, readVoidedRanges, mapVoidedRange, assertVoidedRangesViewReadable,
} from '../numbering/voided-ranges'
import { withdrawnRangesQuery } from '../numbering/withdrawn-ranges'

const SCOPE = { institutionId: 98, model: '55' as const, serie: 1, environment: 'H' as const }
// INU-013 (o retrato do dev: 98, 55/1, 4 a 4, H, 102)
const line = (over: Record<string, unknown> = {}) => ({
  institutionId: 98, id: 1, model: '55', serie: 1, numberFrom: 4, numberTo: 4, environment: 'H', dhRecbto: '2026-11-30 20:49:40',
  protocol: '141260000753839', ...over,
})
const fake = (rows: unknown) => { const calls: { sql: string; params: unknown[] }[] = []; const q: any = { query: jest.fn(async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return [rows] }) }; return { q, calls } }

describe('a consulta — os quatro eixos OBRIGATÓRIOS, tudo por parâmetro', () => {
  it('SELECT das nove colunas da view (NFE-API#9), data por DATE_FORMAT, filtro pelos quatro eixos, ordem por número inicial', () => {
    const { sql, params } = voidedRangesQuery('fiscal_api', SCOPE)
    expect(sql).toMatch(/^SELECT v\.tb_institution_id AS institutionId, v\.id AS id, v\.model AS model, v\.serie AS serie, v\.number_from AS numberFrom, v\.number_to AS numberTo, v\.environment AS environment, DATE_FORMAT\(v\.dh_recbto, '%Y-%m-%d %H:%i:%s'\) AS dhRecbto, v\.protocol AS protocol\s+FROM `fiscal_api`\.vw_invoice_number_voided v WHERE v\.tb_institution_id = \? AND v\.model = \? AND v\.serie = \? AND v\.environment = \? ORDER BY v\.number_from, v\.number_to$/)
    expect(params).toEqual([98, '55', 1, 'H'])
    expect(VOIDED_RANGES_VIEW).toBe('vw_invoice_number_voided')
    expect(voidedRangesSelect('fiscal_api', 'x')).toContain('x.protocol AS protocol')
  })
  it('eixo ausente ou torto é erro de quem chama — nunca "todas as séries"/"todos os ambientes"', () => {
    const bad: [unknown, RegExp][] = [
      [{ ...SCOPE, environment: undefined }, /faixas inutilizadas: ambiente inválido/], [{ ...SCOPE, environment: 'X' }, /ambiente/],
      [{ ...SCOPE, serie: undefined }, /série inválido/], [{ ...SCOPE, serie: 1000 }, /série inválido/], [{ ...SCOPE, serie: '1' }, /série/],
      [{ ...SCOPE, model: '99' }, /modelo fora da numeração NOSSA/], [{ ...SCOPE, model: undefined }, /modelo/],
      [{ ...SCOPE, institutionId: 0 }, /estabelecimento inválido/], [undefined, /estabelecimento/],
    ]
    for (const [scope, re] of bad) expect(() => voidedRangesQuery('fiscal_api', scope as any)).toThrow(re)
    expect(() => voidedRangesQuery('fiscal_api; DROP', SCOPE)).toThrow(/Banco fiscal inválido/)
    expect(() => voidedRangesQuery('fiscal_api', SCOPE, 'v; --')).toThrow(/Alias/)
    expect(voidedRangesQuery('fiscal_api', { ...SCOPE, serie: 0 }).params[2]).toBe(0)
    expect(voidedRangesQuery('fiscal_api', { ...SCOPE, model: '65', environment: 'P' }).params).toEqual([98, '65', 1, 'P'])
  })
  it('gate socrático (B2): o eixo aceita e recusa EXATAMENTE como o das faixas retiradas (a validação foi repetida para a irmã ficar sem diff)', () => {
    const scopes: unknown[] = [SCOPE, { ...SCOPE, serie: 0 }, { ...SCOPE, serie: 999 }, { ...SCOPE, model: '65' }, { ...SCOPE, environment: 'P' },
      { ...SCOPE, institutionId: 2_147_483_647 }, { ...SCOPE, institutionId: 2_147_483_648 }, { ...SCOPE, serie: 1000 }, { ...SCOPE, serie: -1 },
      { ...SCOPE, serie: 1.5 }, { ...SCOPE, model: 'SE' }, { ...SCOPE, model: '57' }, { ...SCOPE, environment: 'h' }, { ...SCOPE, institutionId: '98' },
      { ...SCOPE, institutionId: 0 }, {}, undefined, null]
    const ok = (f: () => unknown) => { try { f(); return true } catch { return false } }
    for (const sc of scopes) {
      expect([sc, ok(() => voidedRangesQuery('fiscal_api', sc as any))]).toEqual([sc, ok(() => withdrawnRangesQuery('fiscal_api', sc as any))])
    }
  })
  it('gate adversarial (LOW-4): o eixo é lido UMA vez — um getter não troca a série entre a validação e a consulta', () => {
    let reads = 0
    const tricky: any = { institutionId: 98, model: '55', environment: 'H', get serie() { reads++; return reads === 1 ? 1 : 2 } }
    expect(voidedRangesQuery('fiscal_api', tricky).params).toEqual([98, '55', 1, 'H'])
  })
})

describe('o mapa ESTRITO — view torta nunca vira dado de quem lê', () => {
  it('102 com protocolo e data (INU-013); 563 com protocolo e data nula (INU-014); 563 sem os dois (INU-015); protocolo de 17 dígitos (INU-028)', () => {
    expect(mapVoidedRange(line(), SCOPE)).toEqual(line())
    expect(mapVoidedRange(line({ dhRecbto: null, protocol: '141260000700001' }), SCOPE)).toEqual(line({ dhRecbto: null, protocol: '141260000700001' }))
    expect(mapVoidedRange(line({ dhRecbto: null, protocol: null }), SCOPE)).toEqual(line({ dhRecbto: null, protocol: null }))
    expect(mapVoidedRange(line({ protocol: '13526000012345678' }), SCOPE).protocol).toBe('13526000012345678')
    expect(mapVoidedRange(line({ numberFrom: 1, numberTo: 999_999_999 }), SCOPE).numberTo).toBe(999_999_999)
    expect(Object.isFrozen(mapVoidedRange(line(), SCOPE))).toBe(true)
  })
  it('falha ALTO: outro eixo, modelo fora de 55/65 (INU-023), ambiente torto, faixa invertida (INU-025) ou além do TNF, número não canônico', () => {
    for (const [over, re] of [
      [{ serie: 2 }, /fora do eixo pedido/], [{ environment: 'P' }, /fora do eixo pedido/], [{ model: '65' }, /fora do eixo pedido/], [{ institutionId: 2 }, /fora do eixo pedido/],
      [{ model: '57' }, /modelo fora do domínio/], [{ environment: 'h' }, /sem ambiente H\/P/],
      [{ numberFrom: 20, numberTo: 10 }, /faixa torta/], [{ numberFrom: 0, numberTo: 0 }, /faixa torta/], [{ numberTo: 1_000_000_000 }, /faixa torta/],
      [{ serie: 1000 }, /série fora do TSerie/],                                                   // INU-024
      [{ numberFrom: 'x' }, /número inicial inválido/], [{ id: null }, /id inválido/], [{ id: 0 }, /id inválido/], [{ institutionId: 0 }, /estabelecimento inválido/],
      [{ id: 5n }, /id inválido \(5n\)/],                                                          // gate adversarial (LOW-5): BigInt não quebra a mensagem
      [{ numberFrom: '1e3' }, /número inicial inválido/], [{ numberTo: '0x10' }, /número final inválido/], [{ serie: '01' }, /série inválido/],
    ] as [Record<string, unknown>, RegExp][]) {
      expect(() => mapVoidedRange(line(over), SCOPE)).toThrow(re)
    }
  })
  it('falha ALTO: protocolo fora do TProt (16 dígitos, letra, número — INU-022), data fora do formato, data sem protocolo (INU-027)', () => {
    for (const [over, re] of [
      [{ protocol: '1412600007538390' }, /protocolo fora do TProt/], [{ protocol: '14126000075383A' }, /protocolo fora do TProt/],
      [{ protocol: 141260000753839 }, /protocolo fora do TProt/], [{ protocol: '' }, /protocolo fora do TProt/], [{ protocol: ' 141260000753839' }, /protocolo fora do TProt/],
      [{ dhRecbto: '2026-11-30T20:49:40Z' }, /dh_recbto inválido/], [{ dhRecbto: new Date() }, /dh_recbto inválido/], [{ dhRecbto: '' }, /dh_recbto inválido/],
      // gates (B6 e LOW-6): o instante tem de existir no calendário — a data zero e o 30 de fevereiro não passam
      [{ dhRecbto: '0000-00-00 00:00:00' }, /dh_recbto inválido/], [{ dhRecbto: '2026-02-30 10:00:00' }, /dh_recbto inválido/], [{ dhRecbto: '2026-11-30 24:00:00' }, /dh_recbto inválido/],
      [{ protocol: null }, /data da resposta e sem protocolo/],
    ] as [Record<string, unknown>, RegExp][]) {
      expect(() => mapVoidedRange(line(over), SCOPE)).toThrow(re)
    }
  })
  it('gate adversarial (MEDIUM-1, LOW-3): o mapa público valida o eixo que recebe, recusa coluna AUSENTE (não vira nulo) e linha que não é registro', () => {
    expect(() => mapVoidedRange(line({ serie: 1000 }), { ...SCOPE, serie: 1000 })).toThrow(/série inválido/)
    expect(() => mapVoidedRange(line({ institutionId: 0 }), { ...SCOPE, institutionId: 0 })).toThrow(/estabelecimento inválido/)
    for (const col of ['protocol', 'dhRecbto', 'id', 'environment']) {
      const r: Record<string, unknown> = line(); delete r[col]
      expect(() => mapVoidedRange(r, SCOPE)).toThrow(new RegExp(`sem a coluna ${col}`))
    }
    for (const r of [null, undefined, 'x', 7]) expect(() => mapVoidedRange(r, SCOPE)).toThrow(/não é um registro/)
    expect(mapVoidedRange(line({ dhRecbto: '2028-02-29 23:59:59' }), SCOPE).dhRecbto).toBe('2028-02-29 23:59:59')   // ano bissexto passa
  })
})

describe('a leitura e a sonda do boot', () => {
  it('devolve as linhas mapeadas, congeladas, na ordem do banco (números como vindos do driver — string ou number)', async () => {
    const { q, calls } = fake([line(), line({ id: '2', numberFrom: '7', numberTo: '9', serie: '1', dhRecbto: null })])
    const out = await readVoidedRanges(q, 'fiscal_api', SCOPE)
    expect(out).toEqual([line(), line({ id: 2, numberFrom: 7, numberTo: 9, dhRecbto: null })])
    expect(out.every(Object.isFrozen)).toBe(true)
    expect(calls[0].params).toEqual([98, '55', 1, 'H'])
  })
  it('driver sem lista de linhas = defeito de quem chamou (falha alto); lista vazia = nenhuma faixa inutilizada', async () => {
    await expect(readVoidedRanges(fake(undefined).q, 'fiscal_api', SCOPE)).rejects.toThrow(/não devolveu linhas/)
    expect(await readVoidedRanges(fake([]).q, 'fiscal_api', SCOPE)).toEqual([])
    await expect(readVoidedRanges(fake([line({ protocol: 'x' })]).q, 'fiscal_api', SCOPE)).rejects.toThrow(/TProt/)
  })
  it('a sonda pergunta `WHERE 1 = 0` com as nove colunas e NÃO tolera a view ausente (NFE-API#9): falha ALTO com o diagnóstico', async () => {
    const { q, calls } = fake([])
    await assertVoidedRangesViewReadable(q, 'fiscal_api')
    expect(calls).toHaveLength(1)
    expect(calls[0].sql).toBe(`${voidedRangesSelect('fiscal_api')} WHERE 1 = 0`)
    expect(calls[0].sql).toMatch(/FROM `fiscal_api`\.vw_invoice_number_voided v WHERE 1 = 0$/)
    // gate socrático (B3): as nove colunas da NFE-API#9, nesta ordem, no SQL da própria sonda (não só "o mesmo SELECT")
    const cols = [...calls[0].sql.matchAll(/v\.([a-z_]+)(?:, '[^']*'\))? AS /g)].map(m => m[1])
    expect(cols).toEqual(['tb_institution_id', 'id', 'model', 'serie', 'number_from', 'number_to', 'environment', 'dh_recbto', 'protocol'])
    for (const err of [Object.assign(new Error("Table 'fiscal_api.vw_invoice_number_voided' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' }),
      Object.assign(new Error('SELECT command denied'), { errno: 1142 }), Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })]) {
      const bad: any = { query: jest.fn(async () => { throw err }) }
      const got = await assertVoidedRangesViewReadable(bad, 'fiscal_api').catch((e: any) => e)
      expect(got.message).toMatch(/faixas inutilizadas.*(ER_NO_SUCH_TABLE|1142|ECONNREFUSED).*migration 003 da nfe-api.*NFE-API#9/)
      expect(got.message).toContain(err.message)                                   // gate adversarial (LOW-2): a causa do driver segue
      expect(got.cause).toBe(err)
    }
    await expect(assertVoidedRangesViewReadable(fake([]).q, 'fiscal-api')).rejects.toThrow(/Banco fiscal inválido/)
  })
  it('a peça só lê a VIEW publicada (nunca a tabela da nfe-api) e não importa o lado de escrita', () => {
    const code = fs.readFileSync(path.resolve(__dirname, '..', 'numbering', 'voided-ranges.ts'), 'utf8')
    const imports = [...code.matchAll(/from '([^']+)'/g)].map(m => m[1]).sort()
    expect(imports).toEqual(['../establishment/issuer-models', '../voice/family-reader', '../voice/kinds', './withdrawn-ranges'])
    expect(code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')).not.toMatch(/\btb_invoice_number_void\b/)
  })
})

describe('a superfície `fiscal-api/reading`', () => {
  it('o leitor, o mapa, a sonda e a constante saem pela superfície; o SQL cru fica só no barrel (F2A1-04); o leitor das faixas retiradas segue lá', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const reading = require('../reading'), barrel = require('../index')
    for (const n of ['VOIDED_RANGES_VIEW', 'mapVoidedRange', 'readVoidedRanges', 'assertVoidedRangesViewReadable', 'readWithdrawnRanges', 'mapWithdrawnRange']) {
      expect([n, n in reading]).toEqual([n, true])
    }
    for (const n of ['voidedRangesSelect', 'voidedRangesQuery']) expect([n, n in reading, n in barrel]).toEqual([n, false, true])
  })
})
