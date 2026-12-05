/**
 * DOMÍNIO FECHADO = CHECK (D-F45; PADROES_BANCO §11) e sessão ESTRITA (D-NE172) — as SONDAS DE BOOT que provam que o MOTOR aplica o que o
 * DDL promete, numa transação SEMPRE desfeita. Desde o NUCLEO.E8.P1 (PM-2, `SETES-DB#2`) elas moram na biblioteca neutra `setes-db/probes`
 * (origem: este arquivo, mesmo comportamento); o núcleo REEXPORTA, por nome, só o que já exportava (R6 do parecer do guardião) — as famílias
 * não mudam de import. `ProbeOptions` não sai daqui (o núcleo nunca o nomeou).
 *
 * CONHECIMENTO NEGATIVO (D-F122 = Q-F132 (a), Valdo 2026-10-12): o MariaDB deixa a SESSÃO desligar o CHECK (`SET SESSION
 * check_constraint_checks = 0`) — nenhum código do workspace usa essa variável (cerca em `f2a-a1.test.ts`); e `INSERT IGNORE … SELECT`
 * REBAIXA a violação do CHECK a aviso: cópia que precisa do domínio confere ANTES de inserir.
 */
export {
  isCheckViolation, isCheckViolationOf, isDataTooLong, assertCheckRefuses, assertLengthRefused,
} from 'setes-db/probes'
export type { CheckProbe, LengthProbe } from 'setes-db/probes'
