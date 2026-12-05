import type { Pool } from 'mysql2/promise'
import { createStrictPool } from 'setes-db/session'
import { logger } from '../log/logger'

/**
 * Pool das APIs fiscais — UMA instância MySQL para o `fiscal_api` E o ERP (D-F9): a mesma conexão
 * lê `setes_central`/`setes_<cliente>` (fonte de fatos, só leitura + a trava da nota — D-F31) e
 * escreve no `fiscal_api`. Invariantes da casa (PADROES_BANCO §9/§10), fixados POR CONEXÃO e
 * conferidos no boot (`assertSessionInvariants`): REPEATABLE READ (Q-G17), sessão em UTC (Q-TZ1),
 * sessão ESTRITA somada ao modo do servidor (D-NE172), modos que quebram o escape do driver
 * recusados (D-NE174) e conferidos em TODA conexão nova (D-NE175).
 *
 * Desde o NUCLEO.E8.P1 (PM-2, `SETES-DB#2`) a sessão da casa mora na biblioteca neutra `setes-db/session` (origem: este arquivo e a
 * cópia gêmea da auth-api, mesmo comportamento — paridade 0/44 no `setes-db:LIB.E1.P2`). Fica AQUI o que é do núcleo: o nome do banco
 * (D-F7: nunca `setes_*`), as variáveis de ambiente (`dbConfigFromEnv`), os padrões 20/200 e o `decimalNumbers`, e o alarme no logger do
 * núcleo. O núcleo REEXPORTA, por nome, só o que já exportava (R6) — nfse-api e nfe-api não mudam de import; nunca `export *` da biblioteca
 * (o `export *` do índice a puxaria inteira).
 * ⚠️ CONHECIMENTO NEGATIVO: `INSERT IGNORE` segue rebaixando o erro a AVISO mesmo na sessão estrita (o `IGNORE` vence o STRICT) — quem
 * precisa do domínio confere ANTES (PADROES_BANCO §11 regra 11 (a)). O banco DEFAULT é o `fiscal_api` (tabelas da casa sem qualificador);
 * todo SQL sobre o ERP qualifica o schema (`setes_x`.…).
 */
export {
  REQUIRED_SQL_MODE, SQL_MODES_STRIPPED_FROM_SESSION, STRICT_SESSION_SQL, sqlModeIsStrict, FORBIDDEN_SQL_MODES, forbiddenSqlModesIn,
  assertSqlModeOfHouse, assertServerSqlModeClean, assertSessionInvariants,
} from 'setes-db/session'

export interface FiscalDbConfig {
  host:     string
  port:     number
  user:     string
  password: string
  /** Nome do banco da casa — D-F7: `fiscal_api` (nunca `setes_*`). */
  database: string
  connectionLimit?: number
  /** Teto da fila de espera por conexão (0 = sem teto). Fila cheia = erro na hora, nunca espera infinita. */
  queueLimit?: number
}

export function dbConfigFromEnv(env: NodeJS.ProcessEnv = process.env): FiscalDbConfig {
  return {
    host:     env.DB_HOST ?? 'localhost',
    port:     Number(env.DB_PORT ?? 3306),
    user:     env.DB_USER ?? '',
    password: env.DB_PASSWORD ?? '',
    database: env.FISCAL_DB_NAME ?? 'fiscal_api',
    connectionLimit: env.DB_POOL_SIZE ? Number(env.DB_POOL_SIZE) : undefined,
    queueLimit: env.DB_POOL_QUEUE_LIMIT ? Number(env.DB_POOL_QUEUE_LIMIT) : undefined,
  }
}

/**
 * O pool do núcleo = a guarda do nome (D-F7) + o pool estrito da casa (`setes-db/session` `createStrictPool`) com os padrões do núcleo.
 * A conexão nova que NÃO recebe um invariante é DESTRUÍDA e o alarme vai ao logger do núcleo (o erro do DRIVER — a única exceção da cerca
 * D-F100, `cercas-portadas-dos-consumidores.test.ts`). Desde a biblioteca, `connectionLimit`/`queueLimit` que não sejam inteiro ≥ 0
 * (ex.: `DB_POOL_SIZE` não numérico) derrubam a criação do pool em vez de seguirem como `NaN`.
 */
export function createFiscalPool(cfg: FiscalDbConfig): Pool {
  if (/^setes_/.test(cfg.database)) {
    throw new Error(`Banco das APIs fiscais não pode se chamar ${cfg.database} — casaria com o SCHEMA_RE dos schemas de cliente (D-F7)`)
  }
  return createStrictPool({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database: cfg.database,
    connectionLimit: cfg.connectionLimit ?? 20,
    queueLimit: cfg.queueLimit ?? 200,
    decimalNumbers: true,
  }, {
    onInvariantViolation: ({ message, err }) => logger.error(message, { err }),
  })
}
