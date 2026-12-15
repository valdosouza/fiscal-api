/// <reference types="jest" />
// fiscal-api:ACESSO.E2.P1.T3 (D-AU44, Valdo 2026-12-14 — completa a D-AU42; ficha
// `Vault/projetos/fiscal-api/SUBJECT/ACESSO/ficha-acesso-e2-p1-access-sai-do-nucleo.md`): desde o 8.0.0 o veredito de acesso mora em
// `auth-api/access`, que lança a classe DELA (mesma forma, outra classe — a auth-api não importa o núcleo, PM-3). O `productAuth` e o
// `sendError` reconhecem o erro da casa pela FORMA da D-AU44, ao pé da letra (nome `HttpError`, status inteiro 400–599, `message` texto,
// `code` texto ou ausente, `fields` lista ou ausente); o que não tem a forma segue como antes (503 no [check], 500 com `ref` no
// `sendError`). O `productAuth` é chamado com dublês de `res`/`next` (molde `call()` do `adversarial-a1-delta-gate`), nunca por um app com
// `errorMiddleware` — ali o `next(err)` cairia no `sendError` e esconderia uma regressão do `productAuth`.
// Gates do ACESSO.E2.P1: cada campo é lido UMA vez e o reconhecimento nunca lança (adversarial L1); o 503 da biblioteca tem mensagem
// própria aqui, para não se confundir com o 503 de reserva do núcleo (L2); os limites 500, 504 e 599 da faixa (L3 e o socrático).
import { generateKeyPairSync } from 'crypto'
import jwt from 'jsonwebtoken'
import { HttpError } from '../errors/http-error'
import { ProductTokenVerifier, ProductAuthError, productAuth, AuthReject } from '../auth/product-jwt'
import { sendError } from '../http/http'
import { logger } from '../log/logger'

/** A classe da `auth-api/access` (auth-api v0.5.0, `src/http/errors.ts:7-13`): MESMA forma, OUTRA classe. */
class ForeignHttpError extends Error {
  constructor(public statusCode: number, message: string, public fields?: { field: string; message: string }[], public code?: string) {
    super(message)
    this.name = 'HttpError'
  }
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const verifier = ProductTokenVerifier.of({ k1: pubPem })
const claims = { institutionId: 7, userId: 30, schemaName: 'setes_cliente' }
const token = () => `Bearer ${jwt.sign(claims, privPem, { algorithm: 'RS256', keyid: 'k1', expiresIn: '1h' })}`

/** O [check] lança `thrown`; devolve o que o `productAuth` respondeu, o log do 401 e se a rota rodou. */
async function call(thrown: unknown) {
  const seen: AuthReject[] = []
  const mw = productAuth(verifier, async () => { throw thrown }, r => { seen.push(r) })
  const res: any = { status: jest.fn(function (this: any) { return this }), json: jest.fn() }
  const next = jest.fn()
  const req: any = { headers: { authorization: token() }, method: 'GET', baseUrl: '/v1/emitter', path: '/' }
  await mw(req, res, next)
  return { seen, next, req, status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] }
}

function viaSendError(err: unknown) {
  const res: any = { status: jest.fn(function (this: any) { return this }), json: jest.fn() }
  sendError(res, err, 'GET /v1/emitter')
  return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] }
}

beforeEach(() => { jest.spyOn(logger, 'error').mockImplementation(() => { /* o log da causa fora do teste */ }) })
afterEach(() => { jest.restoreAllMocks() })

describe('T3 — o [check] que lança o erro de OUTRA classe com a forma da casa (o da `auth-api/access`)', () => {
  it('401 SESSION_REVOKED → 401 com o código, o log do 401 (identity_mismatch) e a rota não roda — não vira 503', async () => {
    const r = await call(new ForeignHttpError(401, 'O acesso deste usuário a este estabelecimento não vale mais — entre de novo', undefined, 'SESSION_REVOKED'))
    expect([r.status, r.body]).toEqual([401, { error: 'O acesso deste usuário a este estabelecimento não vale mais — entre de novo', code: 'SESSION_REVOKED' }])
    expect(r.seen.map(s => s.authClass)).toEqual(['identity_mismatch'])
    expect([r.next.mock.calls.length, r.req.institution]).toEqual([0, undefined])
  })

  it('403 ADMIN_REQUIRED → 403 com o código; nem o log do 401 nem a rota', async () => {
    const r = await call(new ForeignHttpError(403, 'Proibido', undefined, 'ADMIN_REQUIRED'))
    expect([r.status, r.body.code, r.seen.length, r.next.mock.calls.length]).toEqual([403, 'ADMIN_REQUIRED', 0, 0])
  })

  it('400 VALIDATION_FAILED (o `assertSchema` da biblioteca) → 400, nunca 503', async () => {
    const r = await call(new ForeignHttpError(400, 'schemaName inválido: x', undefined, 'VALIDATION_FAILED'))
    expect([r.status, r.body.code, r.next.mock.calls.length]).toEqual([400, 'VALIDATION_FAILED', 0])
  })

  it('503 SESSION_UNAVAILABLE da biblioteca (banco fora) → 503 com a mensagem DELA, sem o log do 401 e sem o log da reserva do núcleo', async () => {
    const r = await call(new ForeignHttpError(503, 'Sessão indisponível na biblioteca', undefined, 'SESSION_UNAVAILABLE'))
    expect([r.status, r.body, r.seen.length, r.next.mock.calls.length])
      .toEqual([503, { error: 'Sessão indisponível na biblioteca', code: 'SESSION_UNAVAILABLE' }, 0, 0])
    expect(logger.error).not.toHaveBeenCalled()             // o caminho de reserva (503 do núcleo) loga "Sessão viva não pôde ser lida"
  })

  it.each([[500, 'INTERNAL'], [504, 'UPSTREAM_TIMEOUT'], [599, 'X']] as const)(
    'a faixa vai até 599: %s da forma → o status dele, não o 503 de reserva (consequência da D-AU44)', async (status, code) => {
      const r = await call(new ForeignHttpError(status, 'da biblioteca', undefined, code))
      expect([r.status, r.body, r.next.mock.calls.length]).toEqual([status, { error: 'da biblioteca', code }, 0])
      expect(logger.error).not.toHaveBeenCalled()
    })

  it('um objeto que NÃO é Error, com a forma inteira, é aceito (a D-AU44 não pede a classe Error)', async () => {
    const r = await call({ name: 'HttpError', statusCode: 401, message: 'entre de novo', code: 'SESSION_REVOKED' })
    expect([r.status, r.body, r.seen.length]).toEqual([401, { error: 'entre de novo', code: 'SESSION_REVOKED' }, 1])
  })
})

describe('T3 — o `sendError` com o erro de OUTRA classe com a forma da casa', () => {
  it('400 com `fields` → 400 com o código e os campos; 503 → 503 com o código', () => {
    const fields = [{ field: 'schemaName', message: 'inválido' }]
    expect(viaSendError(new ForeignHttpError(400, 'Dados inválidos', fields, 'VALIDATION_FAILED')))
      .toEqual({ status: 400, body: { error: 'Dados inválidos', code: 'VALIDATION_FAILED', fields } })
    expect(viaSendError(new ForeignHttpError(503, 'Serviço indisponível — tente novamente', undefined, 'SESSION_UNAVAILABLE')))
      .toEqual({ status: 503, body: { error: 'Serviço indisponível — tente novamente', code: 'SESSION_UNAVAILABLE' } })
  })

  it('o objeto que não é Error, com a forma inteira, também', () => {
    expect(viaSendError({ name: 'HttpError', statusCode: 409, message: 'Em uso' })).toEqual({ status: 409, body: { error: 'Em uso' } })
  })

  it('os limites de cima da faixa: 599 e 504 → o status dele', () => {
    expect(viaSendError(new ForeignHttpError(599, 'x', undefined, 'X'))).toEqual({ status: 599, body: { error: 'x', code: 'X' } })
    expect(viaSendError(new ForeignHttpError(504, 'y'))).toEqual({ status: 504, body: { error: 'y' } })
  })
})

describe('T3 — cada campo é lido UMA vez e o reconhecimento nunca lança (gate adversarial do ACESSO.E2.P1, L1)', () => {
  /** A forma inteira por getters que contam as leituras; o `statusCode` muda de valor depois da 1ª leitura (como um Proxy faria). */
  function counted() {
    const reads: Record<string, number> = { name: 0, message: 0, statusCode: 0, code: 0, fields: 0 }
    const e = {
      get name() { reads.name++; return 'HttpError' },
      get message() { reads.message++; return 'entre de novo' },
      get statusCode() { reads.statusCode++; return reads.statusCode === 1 ? 401 : 99999 },
      get code() { reads.code++; return 'SESSION_REVOKED' },
      get fields() { reads.fields++; return undefined },
    }
    return { e, reads }
  }
  const ONCE = { name: 1, message: 1, statusCode: 1, code: 1, fields: 1 }

  it('[check]: o status lido na 1ª vez decide a resposta e o log do 401; nenhum campo é lido duas vezes', async () => {
    const { e, reads } = counted()
    const r = await call(e)
    expect([r.status, r.body, r.seen.map(s => s.authClass), r.next.mock.calls.length])
      .toEqual([401, { error: 'entre de novo', code: 'SESSION_REVOKED' }, ['identity_mismatch'], 0])
    expect(reads).toEqual(ONCE)
  })

  it('[sendError]: o mesmo', () => {
    const { e, reads } = counted()
    expect(viaSendError(e)).toEqual({ status: 401, body: { error: 'entre de novo', code: 'SESSION_REVOKED' } })
    expect(reads).toEqual(ONCE)
  })

  const throwingName = { get name(): string { throw new Error('getter boom') }, statusCode: 400, message: 'x' }
  const throwsAThrower = { get name(): string { throw { get message(): string { throw new Error('de novo') } } }, statusCode: 400, message: 'x' }

  it.each([['getter que lança', throwingName], ['getter que lança um valor que também lança', throwsAThrower]] as const)(
    '%s: [check] → 503 de reserva, sem derrubar; [sendError] → 500 INTERNAL com ref, sem derrubar', async (_label, thrown) => {
      const r = await call(thrown)
      expect([r.status, r.body, r.next.mock.calls.length]).toEqual([503, { error: 'Serviço indisponível — tente novamente', code: 'SESSION_UNAVAILABLE' }, 0])
      const s = viaSendError(thrown)
      expect([s.status, s.body.code, typeof s.body.ref]).toEqual([500, 'INTERNAL', 'string'])
    })
})

describe('T3 — o que NÃO tem a forma segue como antes: 503 SESSION_UNAVAILABLE no [check], 500 INTERNAL com `ref` no `sendError`', () => {
  const messageNotText = Object.defineProperty(new ForeignHttpError(401, 'x', undefined, 'SESSION_REVOKED'), 'message', { value: 401 })
  const cases: [string, unknown][] = [
    ['outro nome (BadRequestError) com statusCode 400', Object.assign(new Error('ruim'), { name: 'BadRequestError', statusCode: 400 })],
    ['statusCode em texto', new ForeignHttpError('401' as any, 'x', undefined, 'SESSION_REVOKED')],
    ['statusCode fracionário', new ForeignHttpError(401.5, 'x')],
    ['statusCode NaN', new ForeignHttpError(NaN, 'x')],
    ['statusCode 200', new ForeignHttpError(200, 'x')],
    ['statusCode 302', new ForeignHttpError(302, 'x')],
    ['statusCode 399', new ForeignHttpError(399, 'x')],
    ['statusCode 600', new ForeignHttpError(600, 'x')],
    ['code número', new ForeignHttpError(401, 'x', undefined, 7 as any)],
    ['fields que não é lista', new ForeignHttpError(400, 'x', {} as any, 'VALIDATION_FAILED')],
    ['message que não é texto (objeto)', { name: 'HttpError', statusCode: 401, message: 401, code: 'SESSION_REVOKED' }],
    ['message que não é texto (Error com defineProperty)', messageNotText],
    ['objeto sem nome', { statusCode: 401, message: 'x', code: 'SESSION_REVOKED' }],
    ['null', null],
    ['undefined', undefined],
    ['texto', 'string lançada'],
    ['número', 42],
  ]

  it.each(cases)('[check] %s → 503 SESSION_UNAVAILABLE, nunca o status dele, e a rota não roda', async (_label, thrown) => {
    const r = await call(thrown)
    expect([r.status, r.body, r.seen.length, r.next.mock.calls.length])
      .toEqual([503, { error: 'Serviço indisponível — tente novamente', code: 'SESSION_UNAVAILABLE' }, 0, 0])
  })

  it.each(cases)('[sendError] %s → 500 INTERNAL com ref', (_label, thrown) => {
    const r = viaSendError(thrown)
    expect([r.status, r.body.error, r.body.code, typeof r.body.ref]).toEqual([500, 'Erro interno', 'INTERNAL', 'string'])
  })
})

describe('T3 — regressão: a classe do núcleo segue igual', () => {
  it('HttpError do núcleo no [check] → o status e o código dele; ProductAuthError → 401 com a classe no log', async () => {
    const forbidden = await call(new HttpError(403, 'Proibido', undefined, 'ADMIN_REQUIRED'))
    expect([forbidden.status, forbidden.body.code, forbidden.seen.length]).toEqual([403, 'ADMIN_REQUIRED', 0])
    const expired = await call(new ProductAuthError('expirado', 'expired', 'k1'))
    expect([expired.status, expired.seen.map(s => [s.authClass, s.kid])]).toEqual([401, [['expired', 'k1']]])
  })

  it('HttpError do núcleo no `sendError` → o status, o código e os campos dele', () => {
    const fields = [{ field: 'x', message: 'y' }]
    expect(viaSendError(new HttpError(422, 'Não dá', fields, 'VALIDATION_FAILED')))
      .toEqual({ status: 422, body: { error: 'Não dá', code: 'VALIDATION_FAILED', fields } })
  })
})
