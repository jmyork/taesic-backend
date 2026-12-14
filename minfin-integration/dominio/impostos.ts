/**
 * Sistemas de imposto, códigos de imposto e retenções na fonte.
 *
 * Fonte: documentação do Portal do Parceiro da AGT, versão 2 — tabelas do
 * objecto `tax` e do array `withholdingTaxList` em `registarFactura`.
 */

/**
 * `taxType` — `minlength: 2, maxlength: 4`.
 *
 * ⚠️ Cinco valores na v2. O PDF v1.5 tinha quatro: falta-lhe o `CEOC`, e
 * declarava `maxlength: 3`, que não chega para `CEOC`.
 */
export const TIPOS_IMPOSTO = {
  IVA: 'Imposto sobre o Valor Acrescentado',
  IS: 'Imposto de Selo',
  IEC: 'Imposto Especial de Consumo',
  CEOC: 'Contribuição Especial sobre Operações Cambiais',
  NS: 'Não sujeito a imposto',
} as const
export type TipoImposto = keyof typeof TIPOS_IMPOSTO

/** `taxCode` quando `taxType = IVA`. Conjunto fechado. */
export const CODIGOS_IVA = {
  NOR: 'Taxa normal',
  INT: 'Taxa intermédia',
  RED: 'Taxa reduzida',
  ISE: 'Isento',
  OUT: 'Outra',
} as const
export type CodigoIva = keyof typeof CODIGOS_IVA

/**
 * O código que marca uma linha como isenta — e que, na v2, é o que torna
 * `taxExemptionCode` obrigatório.
 *
 * ⚠️ Mudança de regra face ao PDF v1.5, e das que mordem: o PDF exigia o código
 * de isenção quando `taxType = NS`; a v2 exige-o quando **`taxCode = ISE`**.
 * São condições diferentes, sobre campos diferentes. Ver `DIVERGENCIAS.md`
 * #V2-04.
 */
export const CODIGO_ISENTO = 'ISE'

/**
 * `taxCode` fora do IVA NÃO é um conjunto fechado:
 *
 * - `IS`  → a verba do Imposto de Selo ("1", "7.1", "20.4.2", ...) ou `ISE`.
 * - `IEC` → o código pautal ("2202.10.00", "2208.30.00", ...) ou `ISE`.
 *
 * Os dois são tabelas legais que mudam por diploma, e congelá-las aqui em
 * TypeScript garantia só uma coisa: que uma verba nova passava a ser recusada
 * pelo NOSSO validador antes sequer de chegar à AGT. Validamos a FORMA (2 a 10
 * caracteres, e `ISE` sempre aceite) e deixamos o valor à AGT, que é quem tem a
 * tabela verdadeira.
 */
export function codigoDeImpostoValido(
  tipo: TipoImposto,
  codigo: string | null | undefined
): boolean {
  if (codigo === null || codigo === undefined || codigo === '') {
    // A v2 declara `taxCode` como opcional ("No"), com a nota de que é
    // "de preenchimento obrigatório dependendo do valor preenchido no campo
    // taxType". Para IVA é sempre exigido — os cinco valores cobrem todos os
    // casos, incluindo a isenção. Para os restantes, aceita-se ausente.
    return tipo !== 'IVA'
  }

  if (tipo === 'IVA') return codigo in CODIGOS_IVA

  return codigo === CODIGO_ISENTO || (codigo.length >= 2 && codigo.length <= 10)
}

/**
 * `taxCountryRegion` — ISO 3166-1 alpha-2, mais um único valor que não é um
 * país: `AO-CAB`, a região de Cabinda. É por isso que o campo tem
 * `maxlength: 6` e não 2.
 */
export const REGIAO_CABINDA = 'AO-CAB'

export function regiaoDeImpostoValida(valor: string): boolean {
  if (valor === REGIAO_CABINDA) return true
  return /^[A-Z]{2}$/.test(valor)
}

/**
 * `withholdingTaxType` — retenção na fonte / cativação.
 *
 * ⚠️ Dez valores na v2 (o `CFQA` é novo face ao PDF v1.5). E o campo continua
 * declarado com `maxLength: 3` enquanto lista `IRPC`, `IRPS` e `CFQA`, todos de
 * 4 caracteres — a mesma contradição que o PDF já tinha, agora com mais um
 * valor a violá-la. Ver `DIVERGENCIAS.md` #V2-06.
 */
export const TIPOS_RETENCAO = {
  IRT: 'Imposto sobre os Rendimentos do Trabalho',
  II: 'Imposto Industrial',
  IS: 'Imposto de Selo',
  IVA: 'Imposto sobre o Valor Acrescentado',
  IP: 'Imposto Predial',
  IAC: 'Imposto sobre Aplicação de Capitais',
  OU: 'Outros',
  IRPC: 'Imposto sobre o rendimento de pessoas colectivas',
  IRPS: 'Imposto sobre o rendimento de pessoas singulares',
  CFQA: 'Contribuição para a Formação de Quadros Angolanos',
} as const
export type TipoRetencao = keyof typeof TIPOS_RETENCAO

/** Os que excedem o `maxLength: 3` declarado — ver aviso acima. */
export const RETENCOES_ACIMA_DO_LIMITE_DECLARADO: TipoRetencao[] = ['IRPC', 'IRPS', 'CFQA']
