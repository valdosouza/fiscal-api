/// <reference types="jest" />
// fiscal-api:DEPLOY.E1.P4 (PM-4; ficha `projetos/fiscal-api/SUBJECT/DEPLOY/ficha-pacote-2-0-0.md`, prompt_apis_fiscais_isoladas.md §23.13,
// §23.15 e §23.19): T1 — o CORS por ambiente (D-F236). A T2 (a licença sem usuário `licensedKeys`, D-F240 + D-F247) saiu do núcleo com a
// peça de acesso no 8.0.0 (ACESSO.E2.P1, D-AU40): ela mora na `auth-api/access`.
import { assertCorsOrigins } from '../http/http'
import { isProductionEnv } from '../util/environment'
import { fiscalStorageRootFromEnv } from '../storage/fiscal-storage'

describe('CORS por ambiente — D-F236 (assertCorsOrigins com o NODE_ENV)', () => {
  const recusa = (o: string, env: string | undefined) => {
    try { assertCorsOrigins([o], env); return null } catch (e) { return (e as Error).message }
  }

  it('em produção passa https:// de host público', () => {
    expect(assertCorsOrigins(['https://app.x.com.br', 'https://app.setes.com.br'], 'production'))
      .toBe('https://app.x.com.br, https://app.setes.com.br')
  })

  it('em produção recusa http:// e qualquer localhost (127.0.0.1 e *.localhost contam), citando a D-F236', () => {
    for (const o of ['http://localhost:5051', 'https://localhost:5051', 'https://127.0.0.1', 'http://127.0.0.1:8080',
      'https://app.localhost', 'https://localhost', 'https://127.0.0.2', 'https://127.255.255.254', 'https://0.0.0.0']) {
      expect([o, recusa(o, 'production')]).toEqual([o, expect.stringMatching(/D-F236/)])
    }
    expect(recusa('http://app.x.com.br', 'production')).toMatch(/D-F146/)
    expect(recusa('https://127.1', 'production')).toMatch(/D-F146/)          // IPv4 abreviado: fora da forma canônica (o navegador manda 127.0.0.1)   // http público: a D-F146 já recusava, em qualquer ambiente
  })

  it('em produção um item ruim recusa a lista inteira', () => {
    expect(recusa('https://app.x.com.br', 'production')).toBeNull()
    expect(() => assertCorsOrigins(['https://app.x.com.br', 'http://localhost:5051'], 'production')).toThrow(/localhost em produção.*D-F236/)
  })

  it('fora de produção segue a D-F146 como antes: localhost http passa, http público recusa', () => {
    for (const env of ['development', undefined, 'test', '', 'staging']) {
      expect(assertCorsOrigins(['http://localhost:5051', 'https://app.x.com.br'], env)).toBe('http://localhost:5051, https://app.x.com.br')
      expect(recusa('http://app.x.com.br', env)).toMatch(/D-F146/)
    }
  })

  it('as regras da forma canônica (D-F146) valem também em produção e vêm antes', () => {
    expect(recusa('*', 'production')).toMatch(/curinga.*D-F146/)
    expect(recusa('HTTPS://APP.X.COM.BR', 'production')).toMatch(/forma canônica.*D-F146/)
    expect(() => assertCorsOrigins([], 'production')).toThrow(/vazia.*D-F146/)
  })

  it('produção pelo critério ÚNICO do núcleo — o mesmo do storage (maiúscula e espaço contam)', () => {
    for (const env of ['production', 'Production', ' PRODUCTION ', 'production\n']) {
      expect([env, isProductionEnv(env)]).toEqual([env, true])
      expect(recusa('http://localhost:5051', env)).toMatch(/D-F236/)
      expect(() => fiscalStorageRootFromEnv({ NODE_ENV: env } as NodeJS.ProcessEnv, '/app')).toThrow(/STORAGE_PATH ausente em produção/)
    }
    for (const env of [undefined, '', 'prod', 'development', 'productionx']) expect([env, isProductionEnv(env)]).toEqual([env, false])
  })
})
