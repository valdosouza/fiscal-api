import type { IssuerModel } from '../establishment/issuer-models'
import type { TransmissionEnvironment } from '../voice/kinds'
import type { ReadQueryable } from '../voice/family-reader'
import { WITHDRAWN_RANGE_MODELS, type WithdrawnRangeScope } from './withdrawn-ranges'

/**
 * FAIXAS INUTILIZADAS QUE O FISCO ACEITOU — peça própria do núcleo (fiscal-api:FAMILIA.E5.P9; PM-14, Valdo 2026-12-03, literal:
 * "Sim, registre"). Irmã da peça das faixas RETIRADAS (`withdrawn-ranges.ts`, que segue como está): aquela devolve a faixa pendente e a
 * aceita juntas; esta só a que o fisco aceitou (102 ou 563). Pela D-NE301 o ERP web só grava a inutilizada na tabela de controle de
 * sequência com o aceite do fisco, e quem copia é ele (D-NE259); por isso a peça está em `fiscal-api/reading`, com o SQL cru só no barrel
 * (F2A1-04). Como a irmã, é fato da NOSSA numeração (D-NE161), fora do catálogo `VOICE_READINGS`.
 *
 * Fonte: a view `vw_invoice_number_voided` (migration 003 da nfe-api, nfe-api:NFE.E6.P6) — contrato `NFE-API#9`: nove colunas, filtro da
 * resposta 102 ou 563 lido da coluna gerada; a data da resposta (`dh_recbto`) só no 102, nula no 563 (`NFE-API#6`); o protocolo como
 * gravado, podendo vir nulo no 563 (D-NE305). O leitor recebe OBRIGATORIAMENTE os quatro eixos (estabelecimento × modelo × série ×
 * ambiente — os mesmos da irmã, D-NE161/D-NE163). Só SELECT.
 *
 * MAPA ESTRITO (view torta nunca vira dado de quem lê), só no que tem grau T (parecer do `fiscal-tributacao` de 2026-12-05; RF-NFE-81,
 * RF-NFE-44): o protocolo é `TProt` — nulo, ou só dígitos com 15 ou 17 posições; data preenchida (só no 102) exige protocolo (no 102 o
 * fisco sempre cria um, MOC VG L5170-5171); número de 1 a 999.999.999 (`TNF`) e faixa não invertida. O limite de 10.000 números e a série
 * do emitente CPF são regra do PEDIDO (grau L), não domínio da linha: ficam fora.
 *
 * A sonda de boot NÃO tolera a view ausente (`NFE-API#9`): falha ALTO. A ordem da implantação é a migration 003 da nfe-api, o GRANT do
 * `ops/grants.sql` dela e só então o reinício de quem lê.
 */

/** A view publicada das faixas inutilizadas que o fisco aceitou (migration 003 da nfe-api — `NFE-API#9`). */
export const VOIDED_RANGES_VIEW = 'vw_invoice_number_voided'

/** Uma faixa inutilizada que o fisco aceitou, como a view a publica. */
export interface VoidedRange {
  readonly institutionId: number
  /** id do pedido de inutilização (identidade da linha, não da faixa). */
  readonly id:            number
  readonly model:         IssuerModel
  readonly serie:         number
  readonly numberFrom:    number
  readonly numberTo:      number
  readonly environment:   TransmissionEnvironment
  /** Data da resposta do fisco, em UTC (`AAAA-MM-DD HH:MM:SS`); só no 102 — nula no 563 (`NFE-API#6`). */
  readonly dhRecbto:      string | null
  /** Protocolo da inutilização (`TProt`: 15 ou 17 dígitos); no 563 o do pedido original, ou nulo (D-NE305). */
  readonly protocol:      string | null
}

/** Teto do número da nota pelo tipo `TNF` do XSD (1 a 9 dígitos) — local: a constante do lado de escrita fica fora desta peça. */
const MAX_RANGE_NUMBER = 999_999_999
/** `TProt` (`tiposBasico_v4.00.xsd` L59-68). */
const PROTOCOL_FORM = /^(?:[0-9]{15}|[0-9]{17})$/
/** O texto que o `DATE_FORMAT` do SELECT publica. */
const INSTANT_FORM = /^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$/
const IDENT = /^[a-z][a-z0-9_]*$/
const COLUMNS: readonly (readonly [column: string, field: keyof VoidedRange, instant?: boolean])[] = Object.freeze([
  ['tb_institution_id', 'institutionId'], ['id', 'id'], ['model', 'model'], ['serie', 'serie'], ['number_from', 'numberFrom'],
  ['number_to', 'numberTo'], ['environment', 'environment'], ['dh_recbto', 'dhRecbto', true], ['protocol', 'protocol'],
] as const)

function assertScope(scope: WithdrawnRangeScope): WithdrawnRangeScope {
  const intIn = (v: unknown, what: string, min: number, max: number): number => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Error(`Leitura das faixas inutilizadas: ${what} inválido (${JSON.stringify(v)} — inteiro entre ${min} e ${max})`)
    return v
  }
  intIn(scope?.institutionId, 'estabelecimento', 1, 2_147_483_647)
  if (!WITHDRAWN_RANGE_MODELS.includes(scope?.model)) throw new Error(`Leitura das faixas inutilizadas: modelo fora da numeração NOSSA (${JSON.stringify(scope?.model)} — ${WITHDRAWN_RANGE_MODELS.join('/')})`)
  intIn(scope?.serie, 'série', 0, 999)                                   // `TSerie`: 0 a 999
  if (scope?.environment !== 'H' && scope?.environment !== 'P') throw new Error(`Leitura das faixas inutilizadas: ambiente inválido (${JSON.stringify(scope?.environment)} — H/P; faixa de H não inutiliza número de P)`)
  return scope
}

/** SELECT pronto da view das faixas inutilizadas aceitas ([db] = banco fiscal; instantes em UTC). */
export function voidedRangesSelect(db: string, alias = 'v'): string {
  if (!/^[a-z0-9_]+$/.test(db)) throw new Error(`Banco fiscal inválido: ${db}`)
  if (!IDENT.test(alias)) throw new Error(`Alias inválido: ${alias}`)
  const col = ([column, field, instant]: typeof COLUMNS[number]) => instant
    ? `DATE_FORMAT(${alias}.${column}, '%Y-%m-%d %H:%i:%s') AS ${field}`
    : `${alias}.${column} AS ${field}`
  return `SELECT ${COLUMNS.map(col).join(', ')}
    FROM \`${db}\`.${VOIDED_RANGES_VIEW} ${alias}`
}

/** A consulta das faixas inutilizadas aceitas de UM eixo, em ordem de número inicial — tudo por parâmetro. */
export function voidedRangesQuery(db: string, scope: WithdrawnRangeScope, alias = 'v'): { sql: string; params: (number | string)[] } {
  const s = assertScope(scope)
  return {
    // ordem pelas colunas da UNIQUE `uk_invoice_number_void_range` da nfe-api (001:188, com `withdrawn`); toda linha da view tem
    // `withdrawn = 'S'`, então o par é único no eixo e a ordem é total sem o `id`
    sql: `${voidedRangesSelect(db, alias)} WHERE ${alias}.tb_institution_id = ? AND ${alias}.model = ? AND ${alias}.serie = ? AND ${alias}.environment = ? ORDER BY ${alias}.number_from, ${alias}.number_to`,
    params: [s.institutionId, s.model, s.serie, s.environment],
  }
}

/** Mapa ESTRITO de uma linha da view: coluna fora do domínio ou fora do eixo pedido falha ALTO. */
export function mapVoidedRange(r: any, scope: WithdrawnRangeScope): VoidedRange {
  // número ou texto DECIMAL canônico — '1e3', '0x10', ' 5 ' e '01' não são o que o banco devolve (molde de `mapWithdrawnRange`)
  const int = (v: unknown, what: string): number => {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^(?:0|[1-9][0-9]*)$/.test(v) ? Number(v) : NaN)
    if (!Number.isInteger(n) || n < 0) throw new Error(`Linha da view das faixas inutilizadas com ${what} inválido (${JSON.stringify(v)})`)
    return n
  }
  if (r.dhRecbto != null && (typeof r.dhRecbto !== 'string' || !INSTANT_FORM.test(r.dhRecbto))) {
    throw new Error(`Linha da view das faixas inutilizadas com dh_recbto inválido (${JSON.stringify(r.dhRecbto)})`)
  }
  if (r.protocol != null && (typeof r.protocol !== 'string' || !PROTOCOL_FORM.test(r.protocol))) {
    throw new Error(`Linha da view das faixas inutilizadas com protocolo fora do TProt (${JSON.stringify(r.protocol)} — 15 ou 17 dígitos)`)
  }
  const row: VoidedRange = {
    institutionId: int(r.institutionId, 'estabelecimento'), id: int(r.id, 'id'), model: r.model, serie: int(r.serie, 'série'),
    numberFrom: int(r.numberFrom, 'número inicial'), numberTo: int(r.numberTo, 'número final'), environment: r.environment,
    dhRecbto: r.dhRecbto ?? null, protocol: r.protocol ?? null,
  }
  if (!WITHDRAWN_RANGE_MODELS.includes(row.model)) throw new Error(`Linha da view das faixas inutilizadas com modelo fora do domínio (${JSON.stringify(r.model)})`)
  if (row.environment !== 'H' && row.environment !== 'P') throw new Error(`Linha da view das faixas inutilizadas sem ambiente H/P (${JSON.stringify(r.environment)})`)
  if (row.numberFrom < 1 || row.numberTo < row.numberFrom || row.numberTo > MAX_RANGE_NUMBER) {
    throw new Error(`Linha da view das faixas inutilizadas com faixa torta (${row.numberFrom}..${row.numberTo})`)
  }
  if (row.dhRecbto !== null && row.protocol === null) {
    throw new Error(`Linha da view das faixas inutilizadas com a data da resposta e sem protocolo (no 102 o fisco sempre cria um — RF-NFE-81)`)
  }
  if (row.institutionId !== scope.institutionId || row.model !== scope.model || row.serie !== scope.serie || row.environment !== scope.environment) {
    throw new Error(`Linha da view das faixas inutilizadas fora do eixo pedido (${row.institutionId}/${row.model}/${row.serie}/${row.environment})`)
  }
  return Object.freeze(row)
}

/** As faixas inutilizadas que o fisco aceitou, do eixo pedido, mapeadas, em ordem de número inicial. */
export async function readVoidedRanges(q: ReadQueryable, db: string, scope: WithdrawnRangeScope): Promise<VoidedRange[]> {
  const { sql, params } = voidedRangesQuery(db, scope)
  const [rows] = await q.query(sql, params)
  if (!Array.isArray(rows)) throw new Error('Leitura das faixas inutilizadas: o driver não devolveu linhas')
  return rows.map(r => mapVoidedRange(r, scope))
}

/**
 * Boot de quem lê as faixas aceitas (o setes-api, ao copiar para a tabela de controle de sequência — D-NE259; a nfe-api quando trocar a
 * sonda local dela por esta — `NFE-API#8`): a view responde ao SELECT publicado com TODAS as colunas. Falta de view, coluna ou GRANT =
 * falha ALTO no boot (`NFE-API#9`), nunca 500 na 1ª leitura.
 */
export async function assertVoidedRangesViewReadable(q: ReadQueryable, db: string): Promise<void> {
  const sql = `${voidedRangesSelect(db)} WHERE 1 = 0`             // nome de banco torto é erro de quem chama, com a mensagem dele
  try {
    await q.query(sql)
  } catch (err: any) {
    throw new Error(`A view das faixas inutilizadas que o fisco aceitou (${db}.${VOIDED_RANGES_VIEW}) não responde ao SELECT publicado `
      + `(${err?.code ?? err?.errno ?? 'erro'}) — migration 003 da nfe-api não aplicada, coluna faltando ou sem GRANT (NFE-API#9)`)
  }
}
