/// <reference types="jest" />
// fiscal-api:CAMPOS.E1.P1 — a regra pura do motor de campos no subpath `fiscal-api/fields` (D-CF6, D-CF7, D-CF10, PM-3). Ficha:
// projetos/fiscal-api/GERAL/ficha-campos-e1-p1-subpath-fields.md. Os casos de hoje vêm do setes-api (`src/__tests__/field-config.test.ts`,
// sem o cache e sem a busca da tela pela chave — ficam na API); S4 da ficha: chave só PRÓPRIA.
import fs from 'fs'
import path from 'path'
import ts from 'typescript'
import * as subpath from '../fields'
import * as barrel from '../index'
import * as reading from '../reading'
// os TIPOS pela superfície (é por ela que o consumidor os compila — gate socrático, achado 5)
import type { CatalogFieldRow, FieldConfigRow, FieldFlag, FieldPathError, ResolvedField } from '../fields'
import { CLIENT_REQUIRED_MESSAGE, fieldNameToCamel, missingClientRequired, resolveFields } from '../fields/fields'

const SRC = path.resolve(__dirname, '..')
const ENTRY = path.join(SRC, 'fields.ts')
const PIECE_DIR = path.join(SRC, 'fields')

const cat = (fieldName: string, required: 'S' | 'N', kind = 'String', tableName: string | null = 'tb_x'): CatalogFieldRow =>
  ({ fieldName, tableName, kind, required })
const adj = (fieldName: string, required: 'S' | 'N' | null, fieldCaption: string | null = null, mask: string | null = null): FieldConfigRow =>
  ({ fieldName, fieldCaption, required, mask })
/** O catálogo e o ajuste de uma tela, resolvidos (o que a API passa a `missingClientRequired`). */
const screen = (catalog: CatalogFieldRow[], adjustment: FieldConfigRow[]): ResolvedField[] => resolveFields(catalog, adjustment)

describe('CAMPOS.E1.P1.T1 — resolveFields (catálogo × ajuste: o cliente só aperta)', () => {
  it('técnico permanece travado; cliente aperta o opcional; caption e máscara entram (setes-api field-config.test.ts:26-43)', () => {
    expect(resolveFields(
      [cat('id', 'S', 'Integer', 'tb_country'), cat('name', 'N', 'String', 'tb_country')],
      [adj('name', 'S', 'Nome do País')],
    )).toEqual([
      { fieldName: 'id', tableName: 'tb_country', kind: 'Integer', requiredTech: 'S', required: 'S', caption: null, mask: null, customized: 'N' },
      { fieldName: 'name', tableName: 'tb_country', kind: 'String', requiredTech: 'N', required: 'S', caption: 'Nome do País', mask: null,
        customized: 'S' },
    ])
  })

  it('o cliente não afrouxa o técnico: ajuste "N" ou null em campo técnico "S" segue "S" (mas a legenda e a máscara do cliente valem)', () => {
    const [a, b] = resolveFields([cat('a', 'S'), cat('b', 'S')], [adj('a', 'N', 'Legenda', '99.999'), adj('b', null)])
    expect([a.required, a.requiredTech, a.caption, a.mask, a.customized]).toEqual(['S', 'S', 'Legenda', '99.999', 'S'])
    expect([b.required, b.customized]).toEqual(['S', 'S'])
  })

  it('legenda e máscara vazias do cliente seguem vazias — "" não vira null (gate socrático, achado 9)', () => {
    const [a] = resolveFields([cat('a', 'N')], [adj('a', 'S', '', '')])
    const flags: FieldFlag[] = [a.required, a.customized]
    expect([a.caption, a.mask, flags]).toEqual(['', '', ['S', 'S']])
  })

  it('ajuste null herda o catálogo; sem ajuste = "N"; ajuste "N" explícito = "N"', () => {
    const r = resolveFields([cat('a', 'N'), cat('b', 'N'), cat('c', 'N')], [adj('a', null), adj('c', 'N')])
    expect(r.map(f => [f.fieldName, f.required, f.customized])).toEqual([['a', 'N', 'S'], ['b', 'N', 'N'], ['c', 'N', 'S']])
  })

  it('a ordem e o tamanho são os do catálogo: ajuste de campo fora do catálogo não entra; ajuste repetido — vale o último (como o Map de hoje)', () => {
    const r = resolveFields([cat('z', 'N'), cat('a', 'N')], [adj('fora', 'S'), adj('a', 'S', 'primeiro'), adj('a', 'N', 'último')])
    expect(r.map(f => [f.fieldName, f.required, f.caption])).toEqual([['z', 'N', null], ['a', 'N', 'último']])
    expect(resolveFields([], [adj('a', 'S')])).toEqual([])
  })

  it('nome de campo igual a membro herdado não acha ajuste fantasma (S4/S6: registro sem protótipo)', () => {
    const r = resolveFields([cat('constructor', 'N'), cat('__proto__', 'N'), cat('to_string', 'N')], [adj('__proto__', 'S')])
    expect(r.map(f => [f.fieldName, f.required, f.customized])).toEqual([['constructor', 'N', 'N'], ['__proto__', 'S', 'S'], ['to_string', 'N', 'N']])
  })

  it('não altera as entradas e devolve objetos novos', () => {
    const catalog = Object.freeze([Object.freeze(cat('a', 'N'))])
    const adjustment = Object.freeze([Object.freeze(adj('a', 'S'))])
    const r = resolveFields(catalog, adjustment)
    expect(r[0]).not.toBe(catalog[0])
    expect(catalog[0]).toEqual(cat('a', 'N'))
  })
})

describe('CAMPOS.E1.P1.T1 — missingClientRequired (a obrigatoriedade do cliente no salvar)', () => {
  const cities = () => screen([cat('aliq_iss', 'N', 'Float', 'tb_city')], [adj('aliq_iss', 'S')])

  it('falta o campo apertado → erro no camelCase da coluna, com a mensagem comum (field-config.test.ts:60-74)', () => {
    expect(missingClientRequired(cities(), { name: 'Curitiba' })).toEqual([{ field: 'aliqIss', message: CLIENT_REQUIRED_MESSAGE }])
    expect(CLIENT_REQUIRED_MESSAGE).toBe('Campo obrigatório (configuração do cliente)')
  })

  it('preenchido → nada falta; zero e false contam como preenchidos (field-config.test.ts:76-87, :153-164)', () => {
    expect(missingClientRequired(cities(), { aliqIss: 2.5 })).toEqual([])
    expect(missingClientRequired(cities(), { aliqIss: 0 }, {})).toEqual([])
    expect(missingClientRequired(cities(), { aliqIss: false })).toEqual([])
  })

  it('ausente, null, texto vazio ou só espaços = falta; lista vazia também (String([]) = "") e objeto não (igual a hoje — achado 9)', () => {
    for (const v of [undefined, null, '', '   ', '\t\n', [], ['']]) {
      expect([v, missingClientRequired(cities(), { aliqIss: v }).map(e => e.field)]).toEqual([v, ['aliqIss']])
    }
    const none: FieldPathError[] = missingClientRequired(cities(), { aliqIss: {} })
    expect(none).toEqual([])
  })

  it('campo técnico NÃO é reconferido (é do DTO de cada API) e campo não apertado não é conferido (field-config.test.ts:89-98)', () => {
    expect(missingClientRequired(screen([cat('name', 'S', 'String', 'tb_country')], []), {})).toEqual([])
    expect(missingClientRequired(screen([cat('name', 'N')], [adj('name', 'N')]), {})).toEqual([])
    expect(missingClientRequired(screen([cat('name', 'N')], [adj('name', null)]), {})).toEqual([])
  })

  it('caminho declarado pela tela: acha a chave do payload e a peça aninhada; o erro sai NO CAMINHO (field-config.test.ts:102-130)', () => {
    const fields = screen(
      [cat('tb_financial_plans_id', 'N', 'Integer', 'tb_product'), cat('classification_code', 'N', 'String', 'tb_service_ibscbs')],
      [adj('tb_financial_plans_id', 'S'), adj('classification_code', 'S')],
    )
    const paths = { tb_financial_plans_id: 'financialPlansId', classification_code: 'ibscbs.classificationCode' }
    expect(missingClientRequired(fields, { financialPlansId: 3, ibscbs: { classificationCode: '000001', placeIndicatorCode: '100301' } }, paths))
      .toEqual([])
    // ausente / objeto pai null → erro no caminho do payload
    expect(missingClientRequired(fields, { ibscbs: null }, paths).map(e => e.field)).toEqual(['financialPlansId', 'ibscbs.classificationCode'])
    expect(missingClientRequired(fields, { ibscbs: 'texto' }, paths).map(e => e.field)).toEqual(['financialPlansId', 'ibscbs.classificationCode'])
  })

  it('onlyFields: confere SÓ as colunas da porta; sem ele, o catálogo inteiro (field-config.test.ts:134-151)', () => {
    const fields = screen([cat('cnae', 'N'), cat('assessment', 'N')], [adj('cnae', 'S'), adj('assessment', 'S')])
    expect(missingClientRequired(fields, { assessment: '1' }, {}, ['valid_from', 'assessment'])).toEqual([])
    expect(missingClientRequired(fields, {}, {}, ['valid_from', 'assessment']).map(e => e.field)).toEqual(['assessment'])
    expect(missingClientRequired(fields, { assessment: '1' }).map(e => e.field)).toEqual(['cnae'])
    expect(missingClientRequired(fields, {}, {}, []).map(e => e.field)).toEqual([])
  })

  it('onlyFields filtra pela COLUNA, não pelo caminho do payload (a porta do setes-api manda os dois juntos — gate socrático, achado 1)', () => {
    const fields = screen(
      [cat('tb_financial_plans_id', 'N', 'Integer'), cat('classification_code', 'N')],
      [adj('tb_financial_plans_id', 'S'), adj('classification_code', 'S')],
    )
    const paths = { tb_financial_plans_id: 'financialPlansId', classification_code: 'ibscbs.classificationCode' }
    expect(missingClientRequired(fields, {}, paths, ['tb_financial_plans_id']).map(e => e.field)).toEqual(['financialPlansId'])
    expect(missingClientRequired(fields, {}, paths, ['classification_code']).map(e => e.field)).toEqual(['ibscbs.classificationCode'])
    expect(missingClientRequired(fields, {}, paths, ['financialPlansId', 'ibscbs.classificationCode'])).toEqual([])
  })

  it('tela sem catálogo: nada a conferir (field-config.test.ts:166-172 — a busca da tela pela chave fica na API)', () => {
    expect(missingClientRequired([], { qualquer: 1 })).toEqual([])
  })

  it('S4 — chave só PRÓPRIA: nome herdado de Object.prototype é ausente, nunca "preenchido" nem erro de tipo', () => {
    const inherited = screen([cat('value_of', 'N'), cat('constructor', 'N'), cat('to_string', 'N')],
      [adj('value_of', 'S'), adj('constructor', 'S'), adj('to_string', 'S')])
    // hoje: `valueOf`/`constructor`/`toString` achavam a função herdada e passavam; `payloadPaths['constructor']` quebrava o `split`
    expect(missingClientRequired(inherited, {}).map(e => e.field)).toEqual(['valueOf', 'constructor', 'toString'])
    expect(missingClientRequired(inherited, { valueOf: 1, constructor: 'x', toString: 'y' })).toEqual([])
    // degrau do caminho herdado também é ausente
    const nested = screen([cat('code', 'N')], [adj('code', 'S')])
    expect(missingClientRequired(nested, { ibscbs: {} }, { code: 'ibscbs.constructor' }).map(e => e.field)).toEqual(['ibscbs.constructor'])
    // caminho declarado como membro herdado de `payloadPaths` não existe: vale o camelCase
    expect(missingClientRequired(inherited, { valueOf: 1, constructor: 'x', toString: 'y' }, {})).toEqual([])
  })

  it('o array do payload é objeto: índice próprio é achado pelo caminho', () => {
    const fields = screen([cat('first', 'N')], [adj('first', 'S')])
    expect(missingClientRequired(fields, { items: ['a'] }, { first: 'items.0' })).toEqual([])
    expect(missingClientRequired(fields, { items: [] }, { first: 'items.0' }).map(e => e.field)).toEqual(['items.0'])
  })
})

describe('CAMPOS.E1.P1.T1 — fieldNameToCamel', () => {
  it('converte o snake_case da coluna para o camelCase do payload (field-config.test.ts:175-180)', () => {
    expect(fieldNameToCamel('tb_country_id')).toBe('tbCountryId')
    expect(fieldNameToCamel('name')).toBe('name')
    expect(fieldNameToCamel('aliq_iss')).toBe('aliqIss')
    expect(fieldNameToCamel('nfe_v2_code')).toBe('nfeV2Code')
  })
})


const rel = (f: string): string => path.relative(SRC, f).replace(/\\/g, '/')
const norm = (f: string): string => path.resolve(f).replace(/\\/g, '/')

/** Argumento de `require()`/`import()` que não é texto fixo: a cerca não sabe o que ele carrega — recusado. */
const DYNAMIC = '<dinâmico>'

/**
 * Todo especificador de módulo do fonte: import/export (inclusive `import type`), `import x = require()`, `require()` e `import()` com
 * texto ou crase sem substituição, `typeof import()`. Argumento que não é texto fixo vira DYNAMIC (gates de 2026-12-02: a versão antiga só
 * via texto entre aspas e deixava passar o `require` com crase).
 */
function specifiersOf(sf: ts.SourceFile): string[] {
  const out: string[] = []
  const fixed = (n: ts.Node | undefined): string => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : DYNAMIC)
  const visit = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) out.push(fixed(n.moduleSpecifier))
    else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) out.push(fixed(n.moduleReference.expression))
    else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) {
      out.push(fixed(n.arguments[0]))
    } else if (ts.isImportTypeNode(n)) out.push(ts.isLiteralTypeNode(n.argument) ? fixed(n.argument.literal) : DYNAMIC)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

/** De [from], o import [spec] fica DENTRO da peça (a superfície ou a pasta `fields/`)? Senão, o motivo. */
function outsidePiece(from: string, spec: string): string | null {
  if (spec === DYNAMIC) return 'import com argumento que não é texto fixo'
  if (!spec.startsWith('./') && !spec.startsWith('../')) return `pacote ${spec}`
  const target = path.resolve(path.dirname(from), spec) + '.ts'
  return target === ENTRY || target.startsWith(PIECE_DIR + path.sep) ? null : `fora da peça: ${rel(target)}`
}

/** Nomes que a peça nunca usa: o carregador de módulo, o processo, a rede, o tipo do Express e o código montado em texto (`eval`, `Function`
 *  e `globalThis` são do próprio ES2020 — a compilação sozinha não os recusaria). */
const BANNED_NAMES = ['require', 'module', 'exports', 'process', 'global', 'globalThis', 'fetch', 'eval', 'Function', 'Express', 'NodeJS', 'Buffer']

/** O que o FONTE de um arquivo da peça faz fora do permitido, sem compilar: import para fora, diretiva `///`, declaração ambiente ou de
 *  módulo, nome proibido, silenciador do compilador. */
function sourceViolations(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = specifiersOf(sf).map(s => outsidePiece(file, s)).filter((w): w is string => w !== null)
  if (sf.referencedFiles.length + sf.typeReferenceDirectives.length + sf.libReferenceDirectives.length > 0) out.push('diretiva /// <reference>')
  if (/@ts-(?:ignore|nocheck|expect-error)/.test(text)) out.push('silenciador do compilador (@ts-…)')
  const visit = (n: ts.Node): void => {
    if (ts.isModuleDeclaration(n)) out.push('declaração de módulo ou namespace')
    if (ts.canHaveModifiers(n) && ts.getModifiers(n)?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword)) out.push('declaração ambiente (declare)')
    if (ts.isIdentifier(n) && BANNED_NAMES.includes(n.text)) out.push(`nome proibido: ${n.text}`)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

const DISK_CACHE = new Map<string, ts.SourceFile | undefined>()
/**
 * A peça COMPILA SOZINHA só com a biblioteca do ES2020, sem nenhum `@types` (nem node, nem express): `require`, `fetch`, `process`,
 * `setTimeout`, `URL` e `Express` não existem. E o programa não puxa arquivo nenhum fora da peça. [files] = o fonte de cada arquivo da peça.
 */
function compileAlone(files: ReadonlyMap<string, string>): string[] {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, lib: ['lib.es2020.d.ts'], types: [], strict: true, noEmit: true,
  }
  const host = ts.createCompilerHost(options)
  const disk = { getSourceFile: host.getSourceFile.bind(host), fileExists: host.fileExists.bind(host), readFile: host.readFile.bind(host) }
  host.getSourceFile = (f, lang, onError, fresh) => {
    const text = files.get(norm(f))
    if (text !== undefined) return ts.createSourceFile(f, text, lang, true)
    if (!DISK_CACHE.has(f)) DISK_CACHE.set(f, disk.getSourceFile(f, lang, onError, fresh))
    return DISK_CACHE.get(f)
  }
  host.fileExists = f => files.has(norm(f)) || disk.fileExists(f)
  host.readFile = f => files.get(norm(f)) ?? disk.readFile(f)
  const program = ts.createProgram([ENTRY], options, host)
  const strays = program.getSourceFiles().filter(sf => !program.isSourceFileDefaultLibrary(sf) && !files.has(norm(sf.fileName)))
  return [
    ...ts.getPreEmitDiagnostics(program).map(d => `compilador: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`),
    ...strays.map(sf => `arquivo fora da peça no programa: ${sf.fileName}`),
  ]
}

/** A cerca inteira sobre o fonte da peça: primeiro o que se vê sem compilar; limpo, a compilação sozinha. */
function pieceViolations(files: ReadonlyMap<string, string>): string[] {
  const out = [...files].flatMap(([f, text]) => sourceViolations(f, text).map(w => `${rel(f)}: ${w}`))
  return out.length > 0 ? out : compileAlone(files)
}

/** O fonte de HOJE da peça: a superfície e todo `.ts` da pasta `fields/`. */
const realPiece = (): Map<string, string> => new Map([ENTRY, ...fs.readdirSync(PIECE_DIR).filter(n => n.endsWith('.ts')).map(n => path.join(PIECE_DIR, n))]
  .map(f => [norm(f), fs.readFileSync(f, 'utf8')] as [string, string]))
const PIECE = norm(path.join(PIECE_DIR, 'fields.ts'))

describe('CAMPOS.E1.P1.T2 — a superfície `fiscal-api/fields` é PURA (sem banco, sem HTTP, sem tipo de token)', () => {
  it('a peça de hoje passa na cerca inteira: nenhum import fora da peça, nenhum nome proibido, compila sozinha sem `@types`', () => {
    const real = realPiece()
    expect([...real.keys()].map(rel).sort()).toEqual(['fields.ts', 'fields/fields.ts'])
    expect(pieceViolations(real)).toEqual([])
    expect(specifiersOf(ts.createSourceFile(PIECE, real.get(PIECE)!, ts.ScriptTarget.Latest, true))).toEqual([])
  }, 60_000)

  it('autoteste sobre FONTE sintético: cada forma de alcançar banco, HTTP, token, pacote ou o ambiente do Node é recusada', () => {
    const ATTACKS: [string, string][] = [
      ['import do banco', "import { x } from '../db/pool'\nexport const y = x"],
      ['tipo do pacote do banco', "import type { Pool } from 'mysql2/promise'\nexport type P = Pool"],
      ['re-export de HTTP', "export * from '../http/errors'"],
      ['tipo do token', "import type { T } from '../auth/jwt'\nexport type U = T"],
      ['import = require', "import jwt = require('jsonwebtoken')\nexport const j = jwt"],
      ['require com crase', 'export const p = require(`mysql2`)'],
      ['import() com crase', 'export const p = import(`../db/pool`)'],
      ['require com variável', "const n = 'mysql2'\nexport const p = require(n)"],
      ['require guardado', "const r = require\nexport const p = r('mysql2')"],
      ['typeof import()', "export type T = typeof import('../auth/jwt')"],
      ['import só pelo efeito', "import '../erp/facts'"],
      ['fetch global', "export const f = () => fetch('http://x')"],
      ['processo', 'export const e = process.env.X'],
      ['tipos do Express por referência', '/// <reference types="express" />\nexport type R = Express.Request'],
      ['lib do navegador por referência', '/// <reference lib="dom" />\nexport const f = () => 1'],
      ['arquivo por referência', '/// <reference path="../db/pool.ts" />\nexport const x = 1'],
      ['declare module', "declare module '../auth/jwt' { export const k: number }\nexport const x = 1"],
      ['declaração ambiente', "declare const carregar: (s: string) => unknown\nexport const p = (carregar)('my' + 'sql2')"],
      ['eval', "export const x = eval('1')"],
      ['Function', "export const x = new Function('return 1')"],
      ['globalThis', 'export const x = (globalThis as unknown as Record<string, unknown>).fetch'],
      ['silenciador', "// @ts-ignore\nexport const f = () => 1"],
      ['setTimeout (só a compilação sozinha recusa)', 'export const t = setTimeout(() => 0, 1)'],
      ['URL (só a compilação sozinha recusa)', "export const u = new URL('http://x')"],
    ]
    for (const [name, attack] of ATTACKS) {
      const files = realPiece()
      files.set(PIECE, attack)
      expect([name, pieceViolations(files).length > 0]).toEqual([name, true])
    }
    // as duas últimas passam no exame do fonte e só a compilação as pega: a camada do compilador está viva
    for (const [name, attack] of ATTACKS.slice(-2)) {
      expect([name, sourceViolations(PIECE, attack)]).toEqual([name, []])
      const files = realPiece()
      files.set(PIECE, attack)
      expect([name, compileAlone(files).some(w => w.startsWith('compilador: '))]).toEqual([name, true])
    }
  }, 60_000)

  it('autoteste: o programa que puxa arquivo de fora da peça é recusado pela compilação (mesmo sem o exame do fonte); dentro da peça, aceito', () => {
    const out = realPiece()
    out.set(PIECE, "import { createFiscalPool } from '../db/pool'\nexport const p = createFiscalPool")
    expect(compileAlone(out).some(w => w.startsWith('arquivo fora da peça no programa: ') && w.endsWith('/db/pool.ts'))).toBe(true)
    const inside = realPiece()
    inside.set(PIECE, inside.get(PIECE)! + "\nexport { HELPER } from './helper'\n")
    inside.set(norm(path.join(PIECE_DIR, 'helper.ts')), "export const HELPER = 'h'\n")
    expect(pieceViolations(inside)).toEqual([])
  }, 60_000)

  it('sai pelo subpath — e só por ele: nem o índice principal (o das famílias) nem o `fiscal-api/reading` (S2), por nome, por VALOR e pelo grafo', () => {
    expect(Object.keys(subpath).sort()).toEqual(['CLIENT_REQUIRED_MESSAGE', 'fieldNameToCamel', 'missingClientRequired', 'resolveFields'])
    expect(subpath.resolveFields).toBe(resolveFields)
    expect(subpath.missingClientRequired).toBe(missingClientRequired)
    // pelo VALOR, um nível abaixo também (o índice re-exporta namespaces: `export * as access`, `export * as erp`) — gates de 2026-12-02
    const deep = (m: object): unknown[] => Object.values(m).flatMap(v => (v !== null && typeof v === 'object' ? [v, ...Object.values(v)] : [v]))
    const inBarrel = deep(barrel)
    const inReading = deep(reading)
    for (const [n, v] of Object.entries(subpath)) {
      expect([n, n in barrel, n in reading, inBarrel.includes(v), inReading.includes(v)]).toEqual([n, false, false, false, false])
    }
    // pelo GRAFO: nenhum arquivo do núcleo fora da peça e dos testes importa a peça
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
      d.isDirectory() ? (d.name === '__tests__' ? [] : walk(path.join(dir, d.name))) : d.name.endsWith('.ts') ? [path.join(dir, d.name)] : [])
    const importers = walk(SRC).filter(f => f !== ENTRY && !f.startsWith(PIECE_DIR + path.sep))
      .filter(f => specifiersOf(ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true)).some(s => {
        if (!s.startsWith('.')) return false
        const target = path.resolve(path.dirname(f), s)
        return target === ENTRY.slice(0, -3) || target === PIECE_DIR || target.startsWith(PIECE_DIR + path.sep)
      })).map(rel)
    expect(importers).toEqual([])
  })
})
