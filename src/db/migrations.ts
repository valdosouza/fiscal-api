import path from 'path'
import { runMigrations as runHouseMigrations } from 'setes-db/migrations'
import { logger } from '../log/logger'
import { FiscalDbConfig } from './pool'

/**
 * EXECUTOR de migrations do banco `fiscal_api` (D-F35): o núcleo cria o executor e as suas
 * tabelas comuns; cada família (nfse-api, nfe-api) aplica as SUAS migrations com namespace
 * próprio em `_migrations (project, version)`. Duas instâncias sobem juntas (D-F9): a trava
 * nomeada `fiscal_api:migrations` serializa quem aplica.
 *
 * Desde o NUCLEO.E8.P1 (PM-2, `SETES-DB#2`) o executor é o da biblioteca neutra `setes-db/migrations` (origem: este arquivo e a cópia gêmea
 * da auth-api): a mesma sessão estrita conferida antes e depois de cada arquivo (D-NE173/D-NE174/D-NE175), a mesma trava, o mesmo corte de
 * comandos — e a conferência ESTRITA dos arquivos (PADROES_BANCO §11.14) em TODOS os sets, inclusive o do núcleo (D-F237, Valdo
 * 2026-11-15): nome fora de `NNN_nome.sql`, versão repetida, versão aplicada com outro nome ou que o código não conhece (banco à frente) =
 * nada aplicado, antes do 1º arquivo. Fecha o achado R2 do guardião (o executor antigo rodava os dois arquivos de uma versão repetida e o
 * 2º INSERT em `_migrations` falhava DEPOIS do DDL). Consequência da D-F237: nfse-api e nfe-api sobem SEMPRE na mesma versão do núcleo.
 * Fica AQUI o que é do núcleo: a guarda do nome do banco (D-F7) e o logger.
 */

export const CORE_MIGRATIONS_PROJECT = 'fiscal-api'
/** Pasta das migrations do núcleo — resolve igual a partir de src/db (ts) e dist/db (js). */
export const CORE_MIGRATIONS_DIR = path.resolve(__dirname, '..', '..', 'src', 'migrations', 'sql')

/** Um projeto e a pasta das suas migrations (a forma pública de sempre). */
export interface MigrationSet {
  project: string
  dir:     string
}

export { splitStatements } from 'setes-db/migrations'

/**
 * Cria o banco se faltar (utf8mb4_unicode_ci), garante `_migrations` e aplica, NA ORDEM dos sets
 * recebidos (o núcleo primeiro), o que falta de cada projeto. Devolve o que aplicou.
 */
export async function runMigrations(cfg: FiscalDbConfig, sets: MigrationSet[]): Promise<string[]> {
  // a guarda de hoje, inteira: o nome de negócio (D-F7, nunca `setes_*`) e o identificador seguro — a mesma mensagem de sempre
  if (/^setes_/.test(cfg.database) || !/^[a-z0-9_]+$/.test(cfg.database)) throw new Error(`Nome de banco inválido: ${cfg.database}`)
  return runHouseMigrations(
    { host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password },
    { database: cfg.database, sets: sets.map(s => ({ project: s.project, dir: s.dir })), log: logger },
  )
}
