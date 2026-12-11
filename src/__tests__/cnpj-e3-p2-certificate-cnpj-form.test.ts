/// <reference types="jest" />
// fiscal-api:CNPJ.E3.P2 — a FORMA do CNPJ do certificado A1 como fato do banco: o CHECK BINÁRIO `ck_establishment_certificate_cnpj_form`
// (migration 010 — D-CJ4, D-CJ30, D-CJ31; PADROES_BANCO §11 regra 11). Unitário: o texto da 010 (o padrão é o MESMO `CNPJ_FORM` da peça
// `federal-id`) e a sonda do boot com um motor SIMULADO. A semântica do motor de verdade — PCRE/PCRE2 e o `$` antes de `\n`, a colação
// binária, a validação das linhas existentes no ALTER, a versão não registrada, a sonda num motor real — é provada em
// `motor-banco.live.test.ts` (FISCAL_ENGINE_LIVE=1), não aqui. Ficha: projetos/fiscal-api/SUBJECT/CNPJ_ALFANUMERICO/ficha-cnpj-e3-p2-check-forma-certificado.md.
import fs from 'fs'
import path from 'path'
import { CNPJ_FORM } from '../federal-id/federal-id'
import { assertEstablishmentCertificateCnpjFormEnforced } from '../establishment/establishment.repository'
import * as barrel from '../index'

const SQL_010 = fs.readFileSync(path.resolve(__dirname, '..', 'migrations', 'sql', '010_establishment_certificate_cnpj_form.sql'), 'utf8')
const stripSqlComments = (sql: string) => sql.split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n')
const DDL = stripSqlComments(SQL_010)
const CHECK_RE = /\(`cnpj` IS NULL OR `cnpj` COLLATE utf8mb4_bin REGEXP '([^']*)'\)/
const NAME = 'ck_establishment_certificate_cnpj_form'

describe('CNPJ.E3.P2 — migration 010: o CHECK binário de forma do CNPJ do certificado', () => {
  it('um ALTER só, re-executável (D-F123), com o CHECK de NOME certo na colação BINÁRIA e o NULL permitido', () => {
    expect(DDL.trim().split(';').filter(s => s.trim())).toHaveLength(1)
    expect(DDL).toMatch(/^ALTER TABLE `tb_establishment_certificate`\s+ADD CONSTRAINT IF NOT EXISTS `ck_establishment_certificate_cnpj_form`\s+CHECK \(/m)
    expect(DDL).toMatch(CHECK_RE)
    expect(DDL.match(/CONSTRAINT/g)).toHaveLength(1)
  })
  it('o padrão do CHECK é o MESMO `CNPJ_FORM` da peça `fiscal-api/federal-id` (a forma no banco e no código não se separam)', () => {
    expect(CHECK_RE.exec(DDL)?.[1]).toBe(CNPJ_FORM.source)
    expect(CNPJ_FORM.flags).toBe('')                       // sem `i`: a forma é maiúscula — no banco é o COLLATE utf8mb4_bin que garante
  })
  it('o texto sem os comentários não tolera o sentinela, não mexe no modo da sessão nem no CHECK, não apaga nada', () => {
    // `check_constraint_checks` conferido AQUI: a cerca dele (`f2a-a1.test.ts`) lê a pasta principal do workspace, não a worktree
    for (const banned of [/'0'/, /sql_mode/i, /INSERT\s+IGNORE/i, /check_constraint_checks/i, /\bDROP\b/i, /\b(INSERT|UPDATE|DELETE)\b/i]) {
      expect([String(banned), banned.test(DDL)]).toEqual([String(banned), false])
    }
  })
  it('o cabeçalho cita as decisões e o conhecimento negativo: errno 4025, o `$` antes de `\\n`, o global `check_constraint_checks`', () => {
    for (const s of ['D-CJ4', 'D-CJ30', 'D-CJ31', 'D-CJ34', 'D-F35', 'D-F123', 'errno 4025', 'ER_INNODB_AUTOEXTEND_SIZE_OUT_OF_RANGE',
      'assertEstablishmentCertificateCnpjFormEnforced', 'CHAR(14)', 'CHAR_LENGTH(cnpj) = 14', 'check_constraint_checks', 'D-F122'])
      expect([s, SQL_010.includes(s)]).toEqual([s, true])
  })
  it('guarda de cópia dos casos fixos (sondas e motor) contra o padrão, em JS — a semântica do PCRE é a da suíte ao vivo', () => {
    const form = new RegExp(CHECK_RE.exec(DDL)![1])
    for (const v of ['12ABC34501DE35', 'PC3D315K000193', '11222333000181']) expect([v, form.test(v)]).toEqual([v, true])
    // fora do domínio, vazio, minúscula de um válido, letra no DV, 13 posições, máscara cortada em 14, CPF
    for (const v of ['0', '', '12abc34501de35', '12ABC34501DE3A', '12ABC34501DE3', '12ABC345/01DE3', '12345678909'])
      expect([v, form.test(v)]).toEqual([v, false])
    // o DV NÃO é do CHECK (é da peça): DV errado na forma certa passa no banco — quem grava já passou pela peça
    expect(form.test('12ABC34501DE36')).toBe(true)
  })
})

describe('CNPJ.E3.P2 — boot: `assertEstablishmentCertificateCnpjFormEnforced` prova o CHECK pelo NOME', () => {
  const SQL = /^INSERT INTO tb_establishment_certificate \(tb_institution_id, cnpj, deleted\) VALUES \(\?, \?, 'N'\)$/
  function probePool(refuse: (p: any[]) => string | null) {
    const seen: any[][] = []
    const conn = {
      beginTransaction: jest.fn(), rollback: jest.fn(), release: jest.fn(), destroy: jest.fn(),
      query: jest.fn(async (sql: string, p: any[] = []) => {
        seen.push(p)
        expect(sql).toMatch(SQL)
        const constraint = refuse(p)
        // a mensagem do MariaDB e o errno 4025 (o `code` do mysql2 vem com o nome errado — conferir pelo número)
        if (constraint) throw Object.assign(new Error(`CONSTRAINT \`${constraint}\` failed for \`fiscal_api\`.\`tb_establishment_certificate\``),
          { errno: 4025, code: 'ER_INNODB_AUTOEXTEND_SIZE_OUT_OF_RANGE' })
        return [{ affectedRows: 1 }, []]
      }),
    }
    return { pool: { getConnection: jest.fn(async () => conn) } as any, conn, seen }
  }
  // um motor SIMULADO: a forma da 010 avaliada pelo regex do JS (o `$` do JS não casa antes de `\n` — o do PCRE casa; ver a suíte ao vivo)
  const form = new RegExp(CHECK_RE.exec(DDL)![1])
  const engine = (p: any[]): string | null => (p[1] === null || form.test(p[1]) ? null : NAME)

  it('motor que aplica o CHECK binário → sobe; quatro recusas e a forma canônica aceita, PK negativa e própria, DUAS transações desfeitas', async () => {
    const { pool, conn, seen } = probePool(engine)
    await expect(assertEstablishmentCertificateCnpjFormEnforced(pool)).resolves.toBeUndefined()
    expect(seen).toEqual([[-1, '0'], [-2, ''], [-3, '12abc34501de35'], [-4, '12ABC34501DE3A'], [-5, '12ABC34501DE35']])
    expect([conn.beginTransaction.mock.calls.length, conn.rollback.mock.calls.length, conn.release.mock.calls.length,
      conn.destroy.mock.calls.length]).toEqual([2, 2, 2, 0])
  })
  it('motor SEM CHECK (aceita tudo) → o boot falha alto, nomeando o CHECK que falta', async () => {
    await expect(assertEstablishmentCertificateCnpjFormEnforced(probePool(() => null).pool))
      .rejects.toThrow(/ACEITOU o CNPJ do certificado fora do domínio \(0, , 12abc34501de35, 12ABC34501DE3A\).*ck_establishment_certificate_cnpj_form/)
  })
  it('CHECK na colação `_ci` (aceita a minúscula) → o boot falha: o CHECK existe mas NÃO é o domínio publicado', async () => {
    const ci = (p: any[]) => (form.test(String(p[1]).toUpperCase()) ? null : NAME)
    await expect(assertEstablishmentCertificateCnpjFormEnforced(probePool(ci).pool))
      .rejects.toThrow(/ACEITOU o CNPJ do certificado fora do domínio \(12abc34501de35\) e recusou o resto — o CHECK existe mas NÃO é o domínio publicado/)
  })
  it('CHECK que tolera o sentinela \'0\' (a D-CJ5 que a D-CJ31 revogou) ou o texto vazio → o boot falha', async () => {
    const zero = (p: any[]) => (p[1] === '0' ? null : engine(p))
    await expect(assertEstablishmentCertificateCnpjFormEnforced(probePool(zero).pool)).rejects.toThrow(/ACEITOU o CNPJ do certificado fora do domínio \(0\)/)
    const empty = (p: any[]) => (p[1] === '' ? null : engine(p))
    await expect(assertEstablishmentCertificateCnpjFormEnforced(probePool(empty).pool)).rejects.toThrow(/ACEITOU o CNPJ do certificado fora do domínio \(\)/)
  })
  it('CHECK de mesmo nome mais ESTREITO (só dígitos — o `IF NOT EXISTS` não o troca) → o boot falha: o canônico alfanumérico foi recusado', async () => {
    const digitsOnly = (p: any[]) => (p[1] === null || /^[0-9]{14}$/.test(p[1]) ? null : NAME)
    const { pool, conn } = probePool(digitsOnly)
    await expect(assertEstablishmentCertificateCnpjFormEnforced(pool))
      .rejects.toThrow(/RECUSOU o CNPJ canônico 12ABC34501DE35 no certificado — o CHECK é mais ESTREITO que a forma publicada \(D-CJ30\)/)
    expect([conn.rollback.mock.calls.length, conn.release.mock.calls.length]).toEqual([2, 2])        // a sonda positiva também foi desfeita
  })
  it('recusa por OUTRO CHECK não prova o domínio; erro que não é de CHECK sobe como está', async () => {
    await expect(assertEstablishmentCertificateCnpjFormEnforced(probePool(() => 'ck_outro').pool))
      .rejects.toThrow(/foi recusada por OUTRO CHECK, não pelo ck_establishment_certificate_cnpj_form/)
    const dup = probePool(() => null)
    dup.conn.query.mockImplementationOnce(async () => { throw Object.assign(new Error("Duplicate entry '-1' for key 'PRIMARY'"), { errno: 1062 }) })
    await expect(assertEstablishmentCertificateCnpjFormEnforced(dup.pool)).rejects.toThrow(/Duplicate entry/)
    expect(dup.conn.rollback).toHaveBeenCalledTimes(1)
    // na sonda positiva: erro que não é de CHECK sobe como está (e a transação é desfeita)
    const late = probePool(engine)
    late.conn.query.mockImplementation(async (_s: string, p: any[] = []) => {
      if (p[0] === -5) throw Object.assign(new Error('Lock wait timeout exceeded'), { errno: 1205 })
      const c = engine(p)
      if (c) throw Object.assign(new Error(`CONSTRAINT \`${c}\` failed`), { errno: 4025 })
      return [{ affectedRows: 1 }, []]
    })
    await expect(assertEstablishmentCertificateCnpjFormEnforced(late.pool)).rejects.toThrow(/Lock wait timeout/)
    expect(late.conn.rollback).toHaveBeenCalledTimes(2)
  })
  it('ROLLBACK da sonda positiva que falha → a conexão é DESTRUÍDA, nunca devolvida ao pool com a linha aberta', async () => {
    const { pool, conn } = probePool(engine)
    conn.rollback.mockImplementationOnce(async () => undefined).mockImplementationOnce(async () => { throw new Error('conexão caiu') })
    await expect(assertEstablishmentCertificateCnpjFormEnforced(pool)).resolves.toBeUndefined()
    expect([conn.release.mock.calls.length, conn.destroy.mock.calls.length]).toEqual([1, 1])
  })
  it('sai pelo índice principal (a família importa de `fiscal-api`), não pela superfície de leitura', () => {
    expect((barrel as any).assertEstablishmentCertificateCnpjFormEnforced).toBe(assertEstablishmentCertificateCnpjFormEnforced)
    expect(Object.keys(require('../reading'))).not.toContain('assertEstablishmentCertificateCnpjFormEnforced')
  })
})
