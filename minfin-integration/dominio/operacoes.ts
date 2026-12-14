/**
 * `line.operationType` — campo **obrigatório** em cada linha, novo na v2.
 *
 * ── O que se sabe, e o que não se sabe ────────────────────────────────────────
 *
 * A tabela do `line` object em `registarFactura` declara-o obrigatório
 * (`minlength: 2, maxlength: 3`) e lista os doze valores possíveis. **Não diz o
 * que cada um significa**, e o anexo de tabelas do portal não tem a tabela de
 * `operationType`.
 *
 * Por isso as descrições aqui estão a `null`. Não é lacuna por esquecimento: é a
 * recusa deliberada de inventar o significado de uma classificação FISCAL. Um
 * `operationType` errado não dá erro de formato — dá uma factura aceite, com a
 * operação classificada como outra coisa, e isso é matéria de inspecção.
 *
 * ── O único valor com fundamento ──────────────────────────────────────────────
 *
 * `TB`. É o que o exemplo oficial de `registarFactura` usa numa linha de produto
 * comum ("Produto Exemplo 1", quantidade 2, IVA à taxa normal). É evidência
 * directa da própria AGT para exactamente esse caso — e é por isso que é o valor
 * por omissão do mapeamento, com aviso registado.
 *
 * Ver `DIVERGENCIAS.md` #V2-03.
 */

export const TIPOS_DE_OPERACAO = {
  SE: null,
  SS: null,
  STP: null,
  SR: null,
  SIF: null,
  SHS: null,
  ST: null,
  SG: null,
  /** O único documentado por exemplo: linha de produto comum, tributada. */
  TB: 'Usado pelo exemplo oficial numa linha de produto tributada à taxa normal',
  AS: null,
  QT: null,
  RD: null,
} as const satisfies Record<string, string | null>

export type TipoDeOperacao = keyof typeof TIPOS_DE_OPERACAO

export const TIPOS_DE_OPERACAO_VALIDOS = Object.keys(TIPOS_DE_OPERACAO) as TipoDeOperacao[]

export function eTipoDeOperacao(valor: unknown): valor is TipoDeOperacao {
  return typeof valor === 'string' && valor in TIPOS_DE_OPERACAO
}

/**
 * O valor por omissão do mapeamento — ver o raciocínio no cabeçalho.
 *
 * Está aqui, e não escrito à mão no mapeamento, para que a decisão tenha um
 * único sítio onde ser mudada quando a AGT publicar a tabela.
 */
export const TIPO_DE_OPERACAO_POR_OMISSAO: TipoDeOperacao = 'TB'
