/**
 * SUPERFÍCIE da regra pura do motor de campos — `fiscal-api/fields` (`fiscal-api:CAMPOS.E1.P1`; D-CF6, D-CF7 e D-CF10 de
 * `prompts/prompt_frente_campos_todas_telas.md`; PM-3 do fiscal-api).
 *
 * Peça PURA (sem banco, sem HTTP, sem tipo de token): o catálogo técnico apertado pelo ajuste do cliente e a conferência do salvar. O
 * setes-api importa este subpath pelo adaptador `@shared/field-config` (a leitura, o cache e o erro HTTP ficam lá). NÃO sai pelo índice
 * principal nem pelo `fiscal-api/reading`. D-CF10: a auth-api não importa o núcleo — na A2 a peça passa a `auth-api/fields` sem mudar a
 * forma (molde do `fiscal-api/access`).
 */
export * from './fields/fields'
