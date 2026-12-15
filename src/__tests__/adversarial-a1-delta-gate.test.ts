/// <reference types="jest" />
// RE-GATE testar-adversarial do RETRABALHO da costura A1 (passo 4 do plano 10-21 — `Infra-IA/prompts/prompt_frente_auth_api.md`;
// skill `Infra-IA/skills-genericas/testar-adversarial.md`), lado do NÚCLEO: o 503 SESSION_UNAVAILABLE do `productAuth` (a nfse-api usa
// este middleware). 2026-11-01.
//   [RESISTIU] = `it` que passa (a defesa segurou).
// ACESSO.E2.P1 (D-AU40, D-AU43): a peça de acesso saiu do núcleo no 8.0.0 e mora na `auth-api/access`. O [check] aqui é um DUBLÊ da
// sessão viva (erro de driver, 401 SESSION_REVOKED, troca do perfil); a leitura das views e a forma canônica da chave (o 2º e o 3º
// `describe` de antes) são da peça, provadas lá e pelo vetor de contrato dela.
import { generateKeyPairSync } from 'crypto'
import jwt from 'jsonwebtoken'
import { HttpError } from '../errors/http-error'
import { ProductTokenVerifier, ProductAuthError, productAuth, AuthReject } from '../auth/product-jwt'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const verifier = ProductTokenVerifier.of({ k1: pubPem })
const claims = { institutionId: 7, userId: 30, role: 'admin', schemaName: 'setes_cliente' }
const token = () => `Bearer ${jwt.sign(claims, privPem, { algorithm: 'RS256', keyid: 'k1', expiresIn: '1h' })}`

async function call(check: (p: any, iat: number) => Promise<any>) {
  const seen: AuthReject[] = []
  const mw = productAuth(verifier, check, r => { seen.push(r) })
  const res: any = { status: jest.fn(function (this: any) { return this }), json: jest.fn() }
  const next = jest.fn()
  const req: any = { headers: { authorization: token() }, method: 'POST', baseUrl: '/v1/nfse', path: '/1/transmit' }
  await mw(req, res, next)
  return { seen, res, next, req, status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] }
}

/** Dublês do [check] (a sessão viva da `auth-api/access`): o que lança o erro dado, o que nega com 401 e o que devolve o perfil vivo. */
const throwing = (thrown: unknown) => async (): Promise<any> => { throw thrown }
const revoked = () => new HttpError(401, 'O acesso deste usuário a este estabelecimento não vale mais — entre de novo', undefined, 'SESSION_REVOKED')
const liveProfile = (profile: string) => async (p: any) => ({ ...p, role: profile })

describe('[RESISTIU] 503 × 401 no productAuth da nfse-api — o [check] da sessão viva (dublê) atrás do middleware', () => {
  it('banco recusando a conexão → 503 SESSION_UNAVAILABLE, a rota NÃO roda, nada no log do 401, nada da causa na resposta', async () => {
    const r = await call(throwing(Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:3306'), { code: 'ECONNREFUSED', errno: -4078 })))
    expect([r.status, r.body]).toEqual([503, { error: 'Serviço indisponível — tente novamente', code: 'SESSION_UNAVAILABLE' }])
    expect([r.next.mock.calls.length, r.seen.length, r.req.institution]).toEqual([0, 0, undefined])
    expect(JSON.stringify(r.body)).not.toMatch(/ECONNREFUSED|10\.0\.0\.9|3306/)
  })

  it('erro de driver SEM código (mysql2: conexão em estado fechado / pool fechado) e lançamento de não-Error → 503, nunca 401 nem 500', async () => {
    for (const thrown of [Object.assign(new Error("Can't add new command when connection is in closed state"), { fatal: true }),
      new Error('Pool is closed.'), 'string lançada', null, new TypeError("Cannot read properties of undefined (reading 'profile')")]) {
      const r = await call(throwing(thrown))
      expect([String(thrown), r.status, r.body?.code, r.next.mock.calls.length]).toEqual([String(thrown), 503, 'SESSION_UNAVAILABLE', 0])
    }
  })

  it('o [check] do vínculo inativo lança 401 SESSION_REVOKED → 401 com o código e a classe no log (não vira 503)', async () => {
    const r = await call(throwing(revoked()))
    expect([r.status, r.body.code, r.seen.map(s => s.authClass)]).toEqual([401, 'SESSION_REVOKED', ['identity_mismatch']])
  })

  it('o [check] que nega lança 401 e nunca vira 503 (com ou sem código; a rota não roda)', async () => {
    for (const denied of [revoked(), new HttpError(401, 'Não autenticado')]) {
      const r = await call(throwing(denied))
      expect([denied.code, r.status, r.next.mock.calls.length]).toEqual([denied.code, 401, 0])
    }
  })

  it('o check que lança ProductAuthError/HttpError próprio mantém o status e o código (não é engolido pelo 503)', async () => {
    const auth = await call(async () => { throw new ProductAuthError('x', 'expired', 'k1') })
    expect([auth.status, auth.seen.map(s => s.authClass)]).toEqual([401, ['expired']])
    const forbidden = await call(async () => { throw new HttpError(403, 'Proibido', undefined, 'ADMIN_REQUIRED') })
    expect([forbidden.status, forbidden.body.code, forbidden.seen.length]).toEqual([403, 'ADMIN_REQUIRED', 0])
  })

  it('a sessão viva troca o role do token pelo perfil vivo (o token dizia admin, o vínculo diz user)', async () => {
    const r = await call(liveProfile('user'))
    expect([r.next.mock.calls.length, r.req.institution.role]).toEqual([1, 'user'])
  })
})
