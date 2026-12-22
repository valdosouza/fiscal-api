/**
 * SUPERFÍCIE DE LEITURA da biblioteca — `fiscal-api/reading` (D-NE77 = Q-NE77 (a), gates da parte 2 da NE-1a, Valdo 2026-10-12).
 *
 * Na F2a o setes-api passa a importar o núcleo (D-F33) para LER a voz do fisco pelas views publicadas — e só isso: o efeito no ERP é dele,
 * a escrita da voz é das APIs fiscais (D-F11/D-F15). O barrel completo (`fiscal-api`) carrega também o lado de ESCRITA (descritor da
 * família, `withInvoiceTx`, políticas, emitente/A1); a única barreira seria o GRANT, que só falha em EXECUÇÃO, em produção. Este subpath
 * é a fronteira do contrato publicado como fato de COMPILAÇÃO: o vocabulário e a classificação, a projeção comum e os predicados, a leitura
 * por família (`VOICE_READINGS`) e a referência da nota. O leitor que já mapeia (D-NE66 (b)) ENTROU aqui na F2a (`voice/family-reader.ts`);
 * o SQL cru da view (`voice/view-query.ts`) é interno.
 *
 * Gates da A1 da F2a (Valdo 2026-10-12): a superfície é LISTA EXPLÍCITA (antes `export *`) — ficam FORA o SELECT cru (`familyViewSelect`,
 * `transmissionViewSelect` — a linha crua traz o registro como 'S'/'N'; F2A1-04), o booleano `reconfirmationProven` (D-F118 = Q-F124: prova
 * de UMA candidata sem a barreira da vida — quem decide o cancelamento enxerga só o VEREDITO) e a guarda interna `assertOneInvoiceLife`. Os
 * três seguem no barrel (`fiscal-api`) para as famílias e os testes.
 *
 * JANELA DA NE-6 (fiscal-api:FAMILIA.E5.P3, pacote 5.0.0 — D-NE158, D-NE161, D-NE170): entram a leitura publicada da NF-e
 * (`voice/families/merchandise`, já no catálogo), as faixas RETIRADAS da numeração (`numbering/withdrawn-ranges`) e a HABILITAÇÃO por
 * modelo (`establishment/issuer-view` — o ambiente do modelo). O SQL cru das duas peças novas
 * (`withdrawnRangesSelect`/`withdrawnRangesQuery`, `issuerViewSelect`/`issuerViewQuery`) fica FORA, no barrel (F2A1-04; molde D-NE66 (b)).
 *
 * DEPOIS DA D-NE257 (fiscal-api:FAMILIA.E5.P5, pacote 5.1.0): o número do 55 nasce na transmissão, na nfe-api, do último número guardado
 * no núcleo — o lado de ESCRITA (`numbering/number-sequence`) NÃO entra aqui. As faixas seguem publicadas; a tabela de controle de notas do
 * ERP web copia as inutilizações do banco fiscal (D-NE259) e pode usá-las — por onde a cópia lê é da ficha do setes-api.
 *
 * FAMILIA.E5.P9 (PM-14, D-NE301, contrato `NFE-API#9`; pacote 6.1.0): entram as faixas INUTILIZADAS que o fisco aceitou
 * (`numbering/voided-ranges` — 102 ou 563, com a data da resposta só no 102 e o protocolo), para o ERP web copiar à tabela de controle de
 * sequência só com o aceite (D-NE301; quem copia é o ERP web, D-NE259). A peça das faixas retiradas segue como está; o SQL cru da nova (`voidedRangesSelect`/
 * `voidedRangesQuery`) fica FORA, no barrel (F2A1-04).
 *
 * IBS.E1.P3 (D-IB125, D-IB146; pacote 8.1.0): entram os VALORES DE IBS/CBS DO FISCO na NFS-e (`voice/families/service-authority-ibscbs` —
 * a view, o mapa, a leitura, a linha da vigente e a conferência de boot), na janela do 1º leitor real (a conferência dos títulos no
 * setes-api, `setes-api:IBS.E9.P2`). O SQL cru (`serviceAuthorityIbscbsSelect`/`serviceAuthorityIbscbsQuery`) e a lista de colunas
 * (`SERVICE_AUTHORITY_IBSCBS_COLUMNS`) ficam FORA, no barrel (F2A1-04; a lista pode entrar depois sem versão maior). A peça segue fora do
 * índice das famílias e do catálogo `VOICE_READINGS` (não é voz). O GRANT da view é de um passo da nfse-api (P-134).
 *
 * CERCA (`ne1a-superficie.test.ts`): a lista daqui = o que os módulos exportam MENOS a lista de fora (export novo num módulo quebra a cerca até
 * alguém decidir se entra); nada do lado de escrita aparece nela; o setes-api só importa `fiscal-api/reading`.
 */
export * from './voice/kinds'
export {
  frozenColumns, COMMON_TRANSMISSION_COLUMNS, mapCommonView, isLiveTransmission, isAuthorized, currentOf, authorityRecordedOf, inLife,
  fiscalStateOf, isFiscalRecord, blocksNewAttempt, localCancelPendingIn,
} from './voice/reading'
export type {
  // D-NE160 (NE-2, gate socrático L6): `VoiceView` (a forma da view de VOZES) SAIU da superfície junto com `voiceView` — não tem produtor nem
  // consumidor no contrato publicado; a forma segue no barrel como tipo da view própria da NFS-e
  InvoiceBranch, TransmissionView, ViewColumn, VoiceFamilyReading, FiscalState, ServiceFiscalState,
} from './voice/reading'
export * from './voice/family-reader'
export {
  CANCEL_EVENT_CODES, SUBSTITUTION_CANCEL_CODE, EX_OFFICIO_CANCEL_CODE, HUMAN_EFFECT_CANCEL_CODES, mapTransmissionView, isHumanEffectCancel,
  isSubstitutionCancel, SERVICE_VOICE_READING, localCancelPending, reconfirmationCandidate, reconfirmationVerdict,
} from './voice/families/service'
export type { ServiceTransmissionView, ReconfirmReason, ReconfirmVerdict } from './voice/families/service'
export * from './voice/families'
export * from './voice/families/merchandise'
export * from './ref/invoice-ref'
export {
  WITHDRAWN_RANGES_VIEW, WITHDRAWN_RANGE_MODELS, mapWithdrawnRange, readWithdrawnRanges, assertWithdrawnRangesViewReadable,
} from './numbering/withdrawn-ranges'
export type { WithdrawnRange, WithdrawnRangeScope } from './numbering/withdrawn-ranges'
export { VOIDED_RANGES_VIEW, mapVoidedRange, readVoidedRanges, assertVoidedRangesViewReadable } from './numbering/voided-ranges'
export type { VoidedRange } from './numbering/voided-ranges'
export { ISSUER_VIEW, mapIssuerView, readIssuerView, assertIssuerViewReadable } from './establishment/issuer-view'
export type { IssuerView, IssuerViewScope } from './establishment/issuer-view'
export {
  SERVICE_AUTHORITY_IBSCBS_VIEW, mapServiceAuthorityIbscbs, readServiceAuthorityIbscbs, serviceAuthorityIbscbsOf,
  assertServiceAuthorityIbscbsViewReadable,
} from './voice/families/service-authority-ibscbs'
export type { ServiceAuthorityIbscbs, ServiceAuthorityIbscbsAsked } from './voice/families/service-authority-ibscbs'
