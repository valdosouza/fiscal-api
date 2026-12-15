/**
 * NUCLEO.E8.P1 (PM-2, `SETES-DB#2`, D-F237) — o núcleo usa a biblioteca neutra `setes-db` no lugar da cópia gêmea de `src/db/{pool,
 * migrations,check}.ts`. Este arquivo prova o que muda e o que NÃO pode mudar:
 *  (a) o achado R2 do guardião fechado — a conferência ESTRITA dos arquivos (PADROES_BANCO §11.14) em TODOS os sets, inclusive o do núcleo:
 *      versão repetida, nome fora de `NNN_nome.sql`, banco à frente e nome trocado = nada aplicado, antes do 1º arquivo; a guarda do nome do
 *      banco (D-F7) segue a do núcleo, com a mensagem de sempre;
 *  (b) a superfície (R6 e a condição 4 do parecer `projetos/fiscal-api/GERAL/parecer-conceito-nucleo-e8-p1-setes-db-embutido.md`): os três
 *      arquivos reexportam POR NOME só o que já exportavam, e o índice inteiro tem EXATAMENTE os nomes da 5.5.0 — nenhum sai, nenhum nome
 *      só do `setes-db` entra (desde o FAMILIA.E5.P9, pacote 6.1.0: os da 5.5.0 MAIS os seis do leitor das faixas inutilizadas aceitas,
 *      lista à parte — a da 5.5.0 fica como foi tirada);
 *  (c) o alarme da conexão destruída chega ao logger do núcleo, com a frase de sempre;
 *  (d) as migrations do núcleo passam na conferência da biblioteca.
 */
jest.mock('mysql2/promise', () => {
  const handlers: Record<string, (conn: unknown) => void> = {}
  const pool = { on: (ev: string, fn: (conn: unknown) => void) => { handlers[ev] = fn; return pool } }
  const conn = { log: [] as string[], rows: [] as { version: string; name: string }[], query: jest.fn(), end: jest.fn(async () => undefined) }
  return {
    __esModule: true,
    default: { createPool: jest.fn(() => pool), createConnection: jest.fn(async () => conn) },
    __handlers: handlers, __conn: conn,
  }
})

import fs from 'fs'
import os from 'os'
import path from 'path'
import mysql from 'mysql2/promise'
import { listMigrationFiles } from 'setes-db/migrations'
import { runMigrations, CORE_MIGRATIONS_DIR, CORE_MIGRATIONS_PROJECT } from '../db/migrations'
import { createFiscalPool } from '../db/pool'
import { logger } from '../log/logger'

type FakeConn = { log: string[]; rows: { version: string; name: string }[]; query: jest.Mock; end: jest.Mock }
const conn = (jest.requireMock('mysql2/promise') as { __conn: FakeConn }).__conn
const handlers = (jest.requireMock('mysql2/promise') as { __handlers: Record<string, (c: unknown) => void> }).__handlers
const cfg = { host: 'h', port: 1, user: 'u', password: 'p', database: 'fiscal_api_adv_e8' }
const STRICT = 'NO_ENGINE_SUBSTITUTION,STRICT_ALL_TABLES'

beforeEach(() => {
  conn.log = []
  conn.rows = []
  ;(mysql.createConnection as jest.Mock).mockClear()
  conn.query.mockImplementation(async (sql: string) => {
    conn.log.push(sql.split('\n')[0].trim())
    if (/@@SESSION\.sql_mode/.test(sql)) return [[{ m: STRICT, g: 'NO_ENGINE_SUBSTITUTION' }]]
    if (/GET_LOCK/.test(sql)) return [[{ ok: 1 }]]
    if (/SELECT version, name FROM `_migrations`/.test(sql)) return [conn.rows]
    return [[]]
  })
})

const tempSet = (files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e8-mig-'))
  for (const [f, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), sql)
  return { dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) }
}
const applied = () => conn.log.filter(s => s.startsWith('CREATE TABLE IF NOT EXISTS `zz') || s.startsWith('INSERT INTO `_migrations`'))
const coreFiles = () => fs.readdirSync(CORE_MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()
const coreRows = () => coreFiles().map(f => { const m = /^(\d{3})_(.+)\.sql$/.exec(f)!; return { version: m[1], name: m[2] } })

describe('(a) R2 fechado — conferência ESTRITA dos arquivos em todos os sets, antes de aplicar o 1º (D-F237, PADROES_BANCO §11.14)', () => {
  it('versão repetida num set (003_a e 003_b): falha ALTO sem abrir conexão — o executor antigo rodava os dois e o 2º INSERT caía DEPOIS do DDL', async () => {
    const s = tempSet({ '003_a.sql': 'CREATE TABLE IF NOT EXISTS `zz_a` (k INT);\n', '003_b.sql': 'CREATE TABLE IF NOT EXISTS `zz_b` (k INT);\n' })
    try {
      await expect(runMigrations(cfg, [{ project: 'p', dir: s.dir }])).rejects.toThrow(/Versão de migration repetida 003: 003_a\.sql e 003_b\.sql/)
      expect(mysql.createConnection).not.toHaveBeenCalled()
      expect(conn.log).toEqual([])
    } finally { s.done() }
  })

  it('nome fora de `NNN_nome.sql` (003-a.sql): falha ALTO sem abrir conexão', async () => {
    const s = tempSet({ '003-a.sql': 'CREATE TABLE IF NOT EXISTS `zz_a` (k INT);\n' })
    try {
      await expect(runMigrations(cfg, [{ project: 'p', dir: s.dir }])).rejects.toThrow(/fora do padrão NNN_nome\.sql: 003-a\.sql/)
      expect(mysql.createConnection).not.toHaveBeenCalled()
    } finally { s.done() }
  })

  it('banco à frente NO SET DO NÚCLEO (a versão seguinte à última do núcleo aplicada, sem arquivo): a família não sobe e nada é aplicado — nem o set seguinte', async () => {
    // a versão "à frente" é a seguinte à ÚLTIMA do núcleo (era '010' fixa até o CNPJ.E3.P2 trazer a 010 de verdade)
    const ahead = String(Math.max(...coreRows().map(r => Number(r.version))) + 1).padStart(3, '0')
    conn.rows = [...coreRows(), { version: ahead, name: 'x' }]
    const fam = tempSet({ '001_familia.sql': 'CREATE TABLE IF NOT EXISTS `zz_familia` (k INT);\n' })
    try {
      await expect(runMigrations(cfg, [{ project: CORE_MIGRATIONS_PROJECT, dir: CORE_MIGRATIONS_DIR }, { project: 'nfx-api', dir: fam.dir }]))
        .rejects.toThrow(new RegExp(`O banco tem a migration de fiscal-api ${ahead}_x, que este código não conhece — banco à frente do código; não sobe`))
      expect(applied()).toEqual([])
      expect(conn.log.some(s => /RELEASE_LOCK/.test(s))).toBe(true)
    } finally { fam.done() }
  })

  it('nome trocado (001 aplicada como outro_nome × 001_core_baseline.sql): não sobe, nada aplicado', async () => {
    conn.rows = coreRows().map(r => r.version === '001' ? { version: '001', name: 'outro_nome' } : r)
    await expect(runMigrations(cfg, [{ project: CORE_MIGRATIONS_PROJECT, dir: CORE_MIGRATIONS_DIR }]))
      .rejects.toThrow(/A migration de fiscal-api 001 foi aplicada como 'outro_nome' e o arquivo é 'core_baseline' — nome trocado; não sobe/)
    expect(applied()).toEqual([])
  })

  it('banco em dia: o set do núcleo inteiro já aplicado não reaplica nada (a 2ª subida)', async () => {
    conn.rows = coreRows()
    await expect(runMigrations(cfg, [{ project: CORE_MIGRATIONS_PROJECT, dir: CORE_MIGRATIONS_DIR }])).resolves.toEqual([])
    expect(applied()).toEqual([])
  })

  it('o que falta é aplicado na ordem e registrado, com o log do núcleo', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined)
    const s = tempSet({ '001_um.sql': 'CREATE TABLE IF NOT EXISTS `zz_um` (k INT);\n', '002_dois.sql': 'CREATE TABLE IF NOT EXISTS `zz_dois` (k INT);\n' })
    try {
      conn.rows = [{ version: '001', name: 'um' }]
      await expect(runMigrations(cfg, [{ project: 'p', dir: s.dir }])).resolves.toEqual(['p/002_dois'])
      expect(applied()).toEqual(['CREATE TABLE IF NOT EXISTS `zz_dois` (k INT)', 'INSERT INTO `_migrations` (project, version, name) VALUES (?, ?, ?)'])
      expect(info).toHaveBeenCalledWith('Migration aplicada: p 002 - dois', { database: cfg.database })
    } finally { s.done(); info.mockRestore() }
  })

  it('dois sets que aplicam: na ORDEM recebida (o núcleo antes da família), pela conexão com os dados do cfg (gate adversarial LOW-3)', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined)
    const a = tempSet({ '001_a.sql': 'CREATE TABLE IF NOT EXISTS `zz_a` (k INT);\n' })
    const b = tempSet({ '001_b.sql': 'CREATE TABLE IF NOT EXISTS `zz_b` (k INT);\n' })
    try {
      await expect(runMigrations(cfg, [{ project: 'p1', dir: a.dir }, { project: 'p2', dir: b.dir }])).resolves.toEqual(['p1/001_a', 'p2/001_b'])
      expect(conn.log.filter(s => s.startsWith('CREATE TABLE IF NOT EXISTS `zz'))).toEqual(['CREATE TABLE IF NOT EXISTS `zz_a` (k INT)', 'CREATE TABLE IF NOT EXISTS `zz_b` (k INT)'])
      expect(mysql.createConnection).toHaveBeenCalledWith({ host: 'h', port: 1, user: 'u', password: 'p', timezone: 'Z' })
      expect(conn.log).toContain('USE `fiscal_api_adv_e8`')
    } finally { a.done(); b.done(); info.mockRestore() }
  })

  it.each(['setes_x', 'Fiscal-Api', 'fiscal api', ''])('D-F7: banco %j recusado com a mensagem de sempre, sem abrir conexão', async db => {
    await expect(runMigrations({ ...cfg, database: db }, [{ project: CORE_MIGRATIONS_PROJECT, dir: CORE_MIGRATIONS_DIR }]))
      .rejects.toThrow(`Nome de banco inválido: ${db}`)
    expect(mysql.createConnection).not.toHaveBeenCalled()
  })

  it('o `names` da biblioteca não passa pelo núcleo: a forma pública do set é só `project` e `dir`', async () => {
    conn.rows = coreRows()
    const sneaky = { project: CORE_MIGRATIONS_PROJECT, dir: CORE_MIGRATIONS_DIR, names: ['001_core_baseline.sql'] } as unknown as { project: string; dir: string }
    await expect(runMigrations(cfg, [sneaky])).resolves.toEqual([])   // com `names` a biblioteca veria 1 arquivo e acusaria banco à frente
  })
})

describe('(c) o alarme da conexão destruída chega ao logger do núcleo (D-NE175)', () => {
  it('invariante que falha: conexão destruída e `logger.error` com a frase de sempre e o erro cru em `{ err }`', () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined)
    try {
      createFiscalPool({ host: 'h', port: 1, user: 'u', password: 'p', database: 'fiscal_api' })
      const destroy = jest.fn()
      const boom = new Error('sem permissão')
      handlers.connection({ destroy, query: (sql: string, cb: (e: unknown, rows?: unknown) => void) => {
        if (/sql_mode AS m$/.test(sql)) return cb(null, [{ m: STRICT }])
        if (/REPEATABLE READ/.test(sql)) return cb(boom)
        cb(null)
      } })
      expect(destroy).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledTimes(1)
      expect(error).toHaveBeenCalledWith('Conexão nova sem REPEATABLE READ — invariante da casa violada; conexão DESTRUÍDA', { err: boom })
    } finally { error.mockRestore() }
  })

  it('D-F7 segue no núcleo: `setes_*` não vira pool', () => {
    expect(() => createFiscalPool({ host: 'h', port: 1, user: 'u', password: 'p', database: 'setes_x' }))
      .toThrow('Banco das APIs fiscais não pode se chamar setes_x — casaria com o SCHEMA_RE dos schemas de cliente (D-F7)')
  })

  it('os padrões do núcleo seguem 20/200 e decimalNumbers, com os invariantes fixos da casa', () => {
    ;(mysql.createPool as jest.Mock).mockClear()
    createFiscalPool({ host: 'h', port: 1, user: 'u', password: 'p', database: 'fiscal_api' })
    expect((mysql.createPool as jest.Mock).mock.calls[0][0]).toEqual({
      host: 'h', port: 1, user: 'u', password: 'p', database: 'fiscal_api',
      waitForConnections: true, connectionLimit: 20, queueLimit: 200, decimalNumbers: true, timezone: 'Z',
    })
  })

  it('o que o cfg traz vale (0 = fila sem teto); o que não é inteiro ≥ 0 derruba a criação em vez de seguir como NaN (S3)', () => {
    ;(mysql.createPool as jest.Mock).mockClear()
    createFiscalPool({ host: 'h2', port: 2, user: 'u2', password: 'p2', database: 'fiscal_api', connectionLimit: 7, queueLimit: 0 })
    expect((mysql.createPool as jest.Mock).mock.calls[0][0]).toMatchObject({ host: 'h2', port: 2, user: 'u2', password: 'p2', connectionLimit: 7, queueLimit: 0 })
    expect(() => createFiscalPool({ host: 'h', port: 1, user: 'u', password: 'p', database: 'fiscal_api', connectionLimit: Number('x') }))
      .toThrow(/connectionLimit é obrigatório \(inteiro ≥ 0\)/)
  })
})

describe('(d) as migrations do núcleo passam na conferência da biblioteca', () => {
  it('001 a 010, em ordem, nomes no padrão e sem versão repetida (010: CHECK de forma do CNPJ do certificado — CNPJ.E3.P2)', () => {
    expect(listMigrationFiles(CORE_MIGRATIONS_DIR).map(f => f.version)).toEqual(['001', '002', '003', '004', '005', '006', '007', '008', '009', '010'])
  })
})

describe('(b) superfície — o núcleo reexporta POR NOME só o que já tinha; o índice é o da 5.5.0 (R6)', () => {
  const src = (f: string) => fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8')
  it.each([
    ['pool', ['FORBIDDEN_SQL_MODES', 'REQUIRED_SQL_MODE', 'SQL_MODES_STRIPPED_FROM_SESSION', 'STRICT_SESSION_SQL', 'assertServerSqlModeClean',
      'assertSessionInvariants', 'assertSqlModeOfHouse', 'createFiscalPool', 'dbConfigFromEnv', 'forbiddenSqlModesIn', 'sqlModeIsStrict']],
    ['check', ['assertCheckRefuses', 'assertLengthRefused', 'isCheckViolation', 'isCheckViolationOf', 'isDataTooLong']],
    ['migrations', ['CORE_MIGRATIONS_DIR', 'CORE_MIGRATIONS_PROJECT', 'runMigrations', 'splitStatements']],
  ])('db/%s exporta exatamente os nomes de sempre', (f, names) => {
    expect(Object.keys(require(`../db/${f}`)).sort()).toEqual([...(names as string[])].sort())
  })
  it('os tipos públicos são os de sempre e nenhum dos três faz `export *`', () => {
    const types = ['pool.ts', 'check.ts', 'migrations.ts'].flatMap(f => {
      const code = src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
      expect([f, /export\s*\*/.test(code)]).toEqual([f, false])
      const own = [...code.matchAll(/export\s+(?:interface|type)\s+(\w+)/g)].map(m => m[1])
      const re = [...code.matchAll(/export\s+type\s*\{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(s => s.trim()).filter(Boolean))
      return [...own, ...re]
    })
    expect(types.sort()).toEqual(['CheckProbe', 'FiscalDbConfig', 'LengthProbe', 'MigrationSet'])
  })
  it('nenhum nome só do `setes-db` aparece no índice', () => {
    const core = Object.keys(require('../index'))
    for (const n of ['createStrictPool', 'installSessionInvariants', 'listMigrationFiles', 'assertAppliedMatchFiles', 'assertMigrationsUpToDate',
      'MIGRATIONS_TABLE_DDL', 'migrationsLockName', 'assertSafeIdentifier']) expect([n, core.includes(n)]).toEqual([n, false])
  })
  it('o índice inteiro tem EXATAMENTE os nomes da 5.5.0 (e7a88be) mais os do FAMILIA.E5.P9 e do CNPJ.E3.P2, menos o `access`, que saiu no ACESSO.E2.P1 — nada além disso entra ou sai', () => {
    expect(Object.keys(require('../index')).sort()).toEqual([...INDEX_KEYS_5_5_0, ...INDEX_KEYS_FAMILIA_E5_P9, ...INDEX_KEYS_CNPJ_E3_P2]
      .filter(k => !INDEX_KEYS_OUT_ACESSO_E2_P1.includes(k)).sort())
  })
})

// `Object.keys(require('dist/index.js')).sort()` do build de e7a88be (tag v5.5.0), tirado antes de qualquer mudança deste passo
const INDEX_KEYS_5_5_0: string[] = [
  'ACCEPTED_TRANSFORMS', 'AMBIGUOUS_CAUSES', 'AUTHORIZATION_PRESUPPOSED_KINDS', 'AUTHORIZED_KINDS', 'AuthorityHttpError', 'C14N_INCLUSIVE',
  'CANCEL_EVENT_CODES', 'CANCEL_REQUEST_IN_FLIGHT', 'CERTIFICATE_SEALED_STORE', 'CNPJ_FORM', 'COMMON_TRANSMISSION_COLUMNS',
  'CORE_MIGRATIONS_DIR', 'CORE_MIGRATIONS_PROJECT', 'CPF_FORM', 'DEFAULT_TIMEOUT_MS', 'DEFAULT_TIME_ZONE', 'DSIG_NS', 'ELEMENT',
  'EMITTER_FAILURE_CODES', 'ENVELOPED', 'ESTABLISHMENT_IBSCBS_ASSESSMENT_COLUMNS', 'ESTABLISHMENT_IBSCBS_ASSESSMENT_VIEW',
  'EX_OFFICIO_CANCEL_CODE', 'ErrorCatalog', 'ErrorCodes', 'FEDERAL_ID_MASK_LITERALS', 'FINAL_TRANSMISSION_KINDS',
  'FISCAL_CODE_ENVIRONMENTS', 'FISCAL_CODE_MODELS', 'FISCAL_CODE_OWNERS', 'FISCAL_CODE_STATES', 'FISCAL_DOCUMENT_KINDS',
  'FORBIDDEN_SQL_MODES', 'FiscalCodeConflictError', 'FiscalCodeInvalidError', 'FiscalCodeMissingError', 'FiscalCodeStoreError',
  'FiscalFileConflictError', 'FsFiscalStorage', 'HOLDER_SOURCE_LABEL', 'HUMAN_EFFECT_CANCEL_CODES', 'HttpError', 'IBSCBS_ASSESSMENTS',
  'IBSCBS_ASSESSMENT_WITHOUT_OPTION', 'ICP_OID_PF_HOLDER', 'ICP_OID_PJ_HOLDER', 'ISSUER_MODELS', 'ISSUER_MODEL_FACTS', 'ISSUER_VIEW',
  'KIND_CLASS', 'KeyRotationAborted', 'LIVE_VOICE_KINDS', 'MAX_INVOICE_NUMBER', 'MAX_RESPONSE_BYTES', 'MAX_XML_BYTES', 'MAX_XML_DEPTH',
  'MERCHANDISE_TOTAL_CENT_FIELDS', 'MERCHANDISE_TOTAL_FORMULAS', 'MERCHANDISE_VOICE_READING', 'MasterKeyRing', 'MerchandiseTotalError',
  'NOT_REGISTERED_CSTAT', 'NUMBER_SEQUENCE_MODELS', 'NUMBER_SEQUENCE_TABLE', 'OUTCOME_KIND', 'ProductAuthError', 'ProductTokenVerifier',
  'REQUIRED_SQL_MODE', 'ResponseTooLargeError', 'SCHEMA_RE', 'SEALED_STORES', 'SERVICE_AUTHORITY_IBSCBS_COLUMNS',
  'SERVICE_AUTHORITY_IBSCBS_VIEW', 'SERVICE_ISSUER_MODEL', 'SERVICE_VOICE_READING', 'SETES_INSTITUTION_ID',
  'SHORT_COMMAND_LOCK_WAIT_SECONDS', 'SMTP_CREDENTIAL_SEALED_STORE', 'SMTP_PASSWORD_MAX_BYTES', 'SMTP_SECURITIES',
  'SQL_MODES_STRIPPED_FROM_SESSION', 'STORED_KEY_SAMPLES_PER_VERSION', 'STRICT_SESSION_SQL', 'SUBSTITUTION_CANCEL_CODE',
  'StoredKeyRotationAborted', 'TECHNICAL_RESPONSIBLE_ENV', 'TZ_CUTOVER_WALL', 'VOICE_READINGS', 'WEB_TERMINAL', 'WITHDRAWN_RANGES_VIEW',
  'WITHDRAWN_RANGE_MODELS', 'XML_DECLARATION', 'XmlUnreadableError', 'XmlUnwritableError', 'access', 'acquireRefreshLease',
  'ambiguousCauseOf', 'anyEmissionStillInErp', 'assertCertificateWritable', 'assertCheckRefuses', 'assertCorsOrigins',
  'assertEstablishmentIbscbsAssessmentViewReadable', 'assertFamilyViewsReadable', 'assertFiscalCodeDomainsEnforced', 'assertInvoiceTx',
  'assertIssuerEnvironmentDomainEnforced', 'assertIssuerModelDomainEnforced', 'assertIssuerViewReadable', 'assertIssuerWritable',
  'assertLengthRefused', 'assertNumberSequenceDomainsEnforced', 'assertOneInvoiceLife', 'assertRequiredProviderCodesPresent',
  'assertSchema', 'assertServerSqlModeClean', 'assertServiceAuthorityIbscbsViewReadable', 'assertSessionInvariants',
  'assertSmtpCredentialDomainsEnforced', 'assertSqlModeOfHouse', 'assertWithdrawnRangesViewReadable', 'attrOf', 'attributeCount',
  'authRejectLog', 'authorityJson', 'authorityOf', 'authorityRecordedOf', 'authorityRejections', 'blocksNewAttempt', 'branchOf',
  'canonicalizeFederalIdText', 'certificateAad', 'certificateHolder', 'certificateInfo', 'certificateKeyVersions', 'certificateStatus',
  'certificatesOutsideKeyVersion', 'childElementCount', 'classifyAuthorityError', 'clearCertificate', 'clearSmtpCredential',
  'cnpjCheckDigits', 'cnpjFromSubject', 'contains', 'contentionToHttpError', 'corsFor', 'corsOriginProblem', 'countLiveTransmissions',
  'cpfFromSubject', 'createFiscalPool', 'currentOf', 'dbConfigFromEnv', 'defineVoiceFamily', 'deleteCertificate', 'deleteIssuer',
  'elementsOf', 'emissionStillInErp', 'emitterView', 'endProviderFiscalCredential', 'eraseCertificate', 'eraseSmtpCredential', 'erp',
  'erpTransmitted', 'errorMiddleware', 'escapeXmlText', 'establishmentFiscalCredentialOf', 'establishmentIbscbsAssessmentQuery',
  'establishmentIbscbsAssessmentSelect', 'establishmentStillInErp', 'familyViewSelect', 'federalIdOf', 'firstCertificatePem',
  'firstElement', 'firstText', 'fiscalCodeRequirementsOf', 'fiscalSerieFolder', 'fiscalStateOf', 'fiscalStorageRootFromEnv',
  'forbiddenSqlModesIn', 'formatCnpj', 'formatCpf', 'formatFederalId', 'frozenColumns', 'getCertificate', 'getIssuer', 'getSmtpCredential',
  'httpsRequest', 'ibscbsAssessmentOf', 'inLife', 'institutionOf', 'invoiceRef', 'invoiceRefFilter', 'isAdmin', 'isAuthorized',
  'isCheckViolation', 'isCheckViolationOf', 'isDataTooLong', 'isDeadlock', 'isFederalIdFact', 'isFiscalRecord', 'isHumanEffectCancel',
  'isIbscbsAssessment', 'isIbscbsAssessmentDate', 'isIssuerEnabled', 'isIssuerModel', 'isLiveTransmission', 'isLocalCredentialError',
  'isLockWaitTimeout', 'isMerchandiseHumanEffectCancel', 'isResponseTooLarge', 'isServerChainError', 'isSubstitutionCancel', 'isSuper',
  'isTlsCredentialError', 'isValidCnpj', 'isValidCpf', 'isValidFederalId', 'isValidTimeZone', 'isXmlChar', 'isXsdTString',
  'issuerModelStillInErp', 'issuerRowsState', 'issuerViewQuery', 'issuerViewSelect', 'keyMatchesCertificate', 'legacyWallBeforeCutover',
  'listIssuers', 'listProviderFiscalCredentials', 'localCancelPending', 'localCancelPendingIn', 'lockIssuerRows', 'lockNumberSequence',
  'logger', 'looksLikePrivateKeyPem', 'mapCommonView', 'mapEstablishmentIbscbsAssessment', 'mapIssuerView',
  'mapMerchandiseTransmissionView', 'mapServiceAuthorityIbscbs', 'mapTransmissionView', 'mapWithdrawnRange', 'merchandiseInvoiceTotal',
  'merchandiseTotalFormulaAt', 'mod11Ascii48', 'modelsOf', 'monthIn', 'nameIs', 'newCrashRef', 'nextDpsNumber', 'nextInvoiceNumber',
  'normalizeCnpj', 'normalizeCpf', 'notRegisteredProven', 'nowIsoIn', 'openIssuer', 'openNumberSequence', 'openSmtpCredential', 'parseXml',
  'pickMerchandiseTotalFormula', 'pkcs12ToPem', 'productAuth', 'providerFiscalCredentialOf', 'readEstablishmentIbscbsAssessment',
  'readFamilyTransmissions', 'readFamilyTransmissionsMany', 'readFederalIdFact', 'readIssuerView', 'readServiceAuthorityIbscbs',
  'readSmtpPasswordSealedForUpdate', 'readWithdrawnRanges', 'reconfirmationCandidate', 'reconfirmationProven', 'reconfirmationVerdict',
  'recordKindOnce', 'recordVoiceOnce', 'rejectionsMessage', 'releaseCancelRequest', 'releaseRefreshLease', 'renewRefreshLease',
  'requiredFiscalCredentialsFor', 'reserveCancelRequest', 'responseTooLargeAmbiguous', 'rewrapCertificateKey',
  'rewrapSmtpCredentialPassword', 'rotateCertificateKeys', 'rotateStoredKeys', 'route', 'runMigrations', 'runShortCommand', 'safeKid',
  'sampleCertificatesPerKeyVersion', 'sampleSmtpCredentialsPerKeyVersion', 'saveCertificate', 'saveProviderFiscalCredential',
  'saveSmtpCredential', 'sendError', 'sendOk', 'serviceAuthorityIbscbsOf', 'serviceAuthorityIbscbsQuery', 'serviceAuthorityIbscbsSelect',
  'signXml', 'smtpCredentialAad', 'smtpCredentialKeyVersions', 'smtpCredentialStatus', 'smtpCredentialsOutsideKeyVersion',
  'softDeleteIssuer', 'splitStatements', 'sqlKindList', 'sqlModeIsStrict', 'storeCertificate', 'storeSmtpCredential', 'storedKeyVersions',
  'storedSecretsOutsideKeyVersion', 'tagAmbiguous', 'technicalResponsibleFromEnv', 'textOf', 'toDbDateTime', 'toUtcDb', 'toZoneWall',
  'todayIn', 'transmissionViewSelect', 'transport', 'unhandledOutcome', 'uploadCertificate', 'upsertIssuer', 'validateIssuerPair',
  'validatePrivateKeyPem', 'verifyStoredKeys', 'verifyXml', 'withInvoiceTx', 'withTransaction', 'withZoneWall', 'withdrawnRangesQuery',
  'withdrawnRangesSelect', 'writeIssuer', 'xmlElement', 'xmlGroup', 'xmlOptionalElement',]

// FAMILIA.E5.P9 (PM-14, `NFE-API#9`; pacote 6.1.0): o leitor das faixas inutilizadas que o fisco aceitou (`numbering/voided-ranges`)
const INDEX_KEYS_FAMILIA_E5_P9: string[] = [
  'VOIDED_RANGES_VIEW', 'assertVoidedRangesViewReadable', 'mapVoidedRange', 'readVoidedRanges', 'voidedRangesQuery', 'voidedRangesSelect',
]

// CNPJ.E3.P2 (D-CJ4; pacote 6.3.0): a sonda do boot do CHECK de forma do CNPJ do certificado (migration 010)
const INDEX_KEYS_CNPJ_E3_P2: string[] = ['assertEstablishmentCertificateCnpjFormEnforced']
// ACESSO.E2.P1 (D-AU40, D-AU43, versão MAIOR 8.0.0): a peça de acesso saiu do núcleo — o namespace `access` deixa o índice (mora na `auth-api/access`)
const INDEX_KEYS_OUT_ACESSO_E2_P1: string[] = ['access']
