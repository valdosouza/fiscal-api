import { HttpError, FieldError } from './http-error'

/**
 * O erro HTTP da CASA pela FORMA, não só pela classe do núcleo (fiscal-api:ACESSO.E2.P1.T3; D-AU44, Valdo 2026-12-14 — completa a D-AU42).
 * Desde o 8.0.0 o veredito de acesso mora em `auth-api/access`, que lança a classe DELA (a auth-api não importa o núcleo — PM-3), com a
 * MESMA forma do `HttpError` daqui. O `productAuth` e o `sendError` reconhecem os dois: sem isso o 401 `SESSION_REVOKED` do [check] viraria
 * 503 e um 400 `VALIDATION_FAILED` de uma rota viraria 500.
 *
 * A forma é a da D-AU44, ao pé da letra, sem condição a mais: nome `HttpError`, status inteiro de 400 a 599, `message` em texto, `code` em
 * texto ou ausente, `fields` em lista ou ausente. O que não tem a forma segue como antes (o [check] dá 503; o `sendError` dá 500 com `ref`).
 *
 * Devolve o `HttpError` a usar na resposta, ou `null`. O do núcleo volta como está; o de outra classe volta como um `HttpError` do núcleo
 * montado com o que foi lido. Cada campo é lido UMA vez e a função nunca lança (gate adversarial do ACESSO.E2.P1, L1): um getter que lança
 * ou um Proxy que muda de valor entre leituras não derruba o `sendError` nem o `productAuth` — vira o caminho de antes.
 * Peça INTERNA: fora do barril (o consumidor que precisar da regra pede a decisão).
 */
export function houseHttpErrorOf(e: unknown): HttpError | null {
  try {
    if (e instanceof HttpError) return e
    if (typeof e !== 'object' || e === null) return null
    const { name, message, statusCode, code, fields } = e as {
      name?: unknown; message?: unknown; statusCode?: unknown; code?: unknown; fields?: unknown
    }
    if (name !== 'HttpError' || typeof message !== 'string') return null
    if (typeof statusCode !== 'number' || !Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) return null
    if (code !== undefined && typeof code !== 'string') return null
    if (fields !== undefined && !Array.isArray(fields)) return null
    return new HttpError(statusCode, message, fields as FieldError[] | undefined, code)
  } catch {
    return null
  }
}
