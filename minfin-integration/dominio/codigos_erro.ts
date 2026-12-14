/**
 * Catálogo de códigos de erro da API v2.
 *
 * ── Porque é que isto está indexado POR SERVIÇO ───────────────────────────────
 *
 * Porque o mesmo código não quer dizer o mesmo em todos os serviços. Não é
 * suposição — está na documentação do portal, e foi verificado página a página:
 *
 *   E06  registarFactura  → "A data de criação do pedido «creationDate» não está
 *                            dentro do período permitido"
 *        solicitarSerie   → "Contribuinte não aderiu à facturação electrónica"
 *
 *   E31  listarFacturas   → "Assinatura do produtor ≠ registos de certificação"
 *        solicitarSerie   → "Código de série já em utilização para o contribuinte"
 *
 *   E39  listarFacturas   → "Assinatura do produtor ≠ processo de certificação"
 *        os restantes     → o mesmo texto, mas onde `listarFacturas` usa E39 os
 *                            outros usam E40 para a assinatura DA CHAMADA
 *
 * Um `Record<codigo, descricao>` único era mais simples de escrever e daria a
 * mensagem errada exactamente nos casos em que ela importa.
 *
 * ── Nota sobre a reconstrução a partir do PDF v1.5 ────────────────────────────
 *
 * A tabela de `registarFactura` deste ficheiro foi originalmente reconstruída da
 * extracção do PDF "Blueprint v1.5", onde a coluna das regras de negócio está
 * desalinhada da dos códigos. A documentação do portal v2 publica a mesma tabela
 * já alinhada, e **confirma a reconstrução código a código** — incluindo o par
 * `E08`/`E39`, que era o ponto onde o desalinhamento se notava. A única
 * diferença é o `E46`, novo na v2.
 */

/** Os sete serviços com schema publicado no portal. */
export const SERVICOS = [
  'registarFactura',
  'obterEstado',
  'listarFacturas',
  'consultarFactura',
  'solicitarSerie',
  'listarSeries',
  'validarDocumento',
] as const
export type Servico = (typeof SERVICOS)[number]

/**
 * Serviços que a página "Serviços Especificados" lista mas que **não têm página
 * de especificação** no portal — sem schema de pedido, de resposta, nem tabela
 * de erros.
 *
 * Estão aqui nomeados de propósito: é a diferença entre "esquecemo-nos" e
 * "sabemos que existem e não há por onde os implementar". Ver `DIVERGENCIAS.md`
 * #V2-01.
 */
export const SERVICOS_SEM_ESPECIFICACAO = [
  'anularFactura',
  'estenderSerie',
  'comunicarInventario',
  'submeterInventario',
  'comunicarServicosEstrangeiro',
] as const
export type ServicoSemEspecificacao = (typeof SERVICOS_SEM_ESPECIFICACAO)[number]

/** `registarFactura`. */
const REGISTAR_FACTURA: Record<string, string> = {
  E01: 'Falta de parâmetro <parâmetro>.',
  E02: 'Formato inválido do parâmetro <parâmetro>.',
  E03: 'Valor não esperado do parâmetro <parâmetro>.',
  E04: 'O número de documentos declarado em "numberOfEntries" não coincide com o número de ocorrências do array "documents".',
  E05: 'Número fiscal do emissor especificado no parâmetro <parâmetro> não possui actividade registada no sistema da AGT.',
  E06: 'A data de criação do pedido especificado no parâmetro "creationDate" não está dentro do período permitido.',
  E07: 'Software de facturação especificado no parâmetro "softwareValidationNumber" não está certificado.',
  E08: 'A assinatura do Produtor de Software "jwsSoftwareSignature" não está de acordo com a informação transmitida.',
  E09: 'Documento especificado no parâmetro <parâmetro> já consta no repositório do sistema.',
  E10: 'Incorrecta especificação do contribuinte no preenchimento dos parâmetros de identificação do cliente.',
  E11: 'Número fiscal Angolano especificado no parâmetro <parâmetro> é desconhecido no sistema da AGT.',
  E12: 'Incorrecto número de linha de artigo preenchido no parâmetro "lineNumber", originando repetição ou quebra de sequência.',
  E13: 'É esperado documento de facturação de referência para o documento transmitido, e não foi especificado.',
  E14: 'Documento de referência preenchido é desconhecido do sistema.',
  E15: 'Não podem ser especificados em simultâneo os parâmetros <parâmetro1> e <parâmetro2>.',
  E16: 'Numa nota de crédito, a soma dos valores a crédito das linhas tem de ser inferior à soma dos valores a débito.',
  E17: 'Num documento diferente de nota de crédito, a soma dos valores a crédito das linhas tem de ser superior à soma dos valores a débito.',
  E18: 'Combinação não permitida dos campos <parâmetro1>, <parâmetro2>, <parâmetro3>, <parâmetro4>.',
  E19: 'O campo "taxBase" não pode estar especificado simultaneamente com "debitAmount" ou "creditAmount".',
  E20: 'Combinação não permitida dos campos <parâmetro1>, <parâmetro2>.',
  E21: 'Valor do campo <parâmetro> não coincide com a aplicação da fórmula: quantity × unitPriceBase.',
  E22: 'Valor total de impostos do documento "taxPayable" não corresponde à soma dos impostos de todas as linhas.',
  E23: 'Valor total do documento sem impostos "netTotal" não corresponde à soma dos valores sem impostos de todas as linhas.',
  E24: 'Valor total do documento com impostos "grossTotal" não corresponde à soma dos valores com impostos de todas as linhas.',
  E25: 'Valor registado no campo "grossTotal" não corresponde ao valor na divisa utilizada ao câmbio indicado.',
  E26: 'Utilização incorrecta do campo "lines" para este tipo de documento.',
  E27: 'Utilização incorrecta do campo "paymentReceipt" para este tipo de documento.',
  E28: 'Número fiscal do emissor especificado no parâmetro <parâmetro> não aderiu à facturação electrónica no sistema da AGT.',
  E29: 'A data de emissão do documento "documentDate" é anterior à data de adesão do contribuinte à facturação electrónica.',
  E39: 'Os dados constantes na assinatura do Produtor de Software "jwsSoftwareSignature" não estão de acordo com o processo de Certificação do Software.',
  E40: 'Os dados constantes na assinatura da chamada do serviço "jwsSignature" não estão de acordo com a informação da chamada.',
  E41: 'A soma dos valores a regularizar para o documento dado em "OriginatingON" excede o montante remanescente do referido documento.',
  E42: 'A soma dos valores a anular/devolver para o mesmo documento base excede o montante ainda não anulado/devolvido.',
  E43: 'A quantidade assinalada no campo "quantity" deverá ser zero para correcções com o campo "taxBase".',
  E46: 'A emissão de documentos com o mesmo número não é aceite.',
}

/** Erros de CHAMADA, comuns às tabelas de saída dos serviços de consulta. */
const CHAMADA: Record<string, string> = {
  E93: 'Documento desconhecido.',
  E94: 'Erro na chamada: NIF diferente.',
  E95: 'Erro na chamada: NIF emissor diferente.',
  E96: 'Erro na chamada: solicitação ainda em processamento, ou solicitação mal efectuada (erro de estrutura).',
  E97: 'Erro na chamada: solicitação prematura.',
  E98: 'Erro na chamada: demasiadas solicitações repetidas.',
  E99: 'Outro erro não detalhado.',
}

/** `obterEstado`, `consultarFactura` e `listarSeries` partilham esta tabela. */
const ASSINATURAS: Record<string, string> = {
  E08: REGISTAR_FACTURA.E08,
  E39: REGISTAR_FACTURA.E39,
  E40: REGISTAR_FACTURA.E40,
}

/**
 * `listarFacturas`. A tabela anómala, e continua anómala na v2: usa E31 onde as
 * outras usam E39, usa E39 onde as outras usam E40, e não menciona E40 de todo.
 */
const LISTAR_FACTURAS: Record<string, string> = {
  E08: REGISTAR_FACTURA.E08,
  E31: 'Os dados constantes na assinatura do Produtor de Software não estão de acordo com os registos de Certificação do Software.',
  E39: REGISTAR_FACTURA.E39,
  // Não documentado para este serviço, mas é o código que todos os outros usam
  // para a mesma falha. Nunca deve produzir uma mensagem pior que "desconhecido".
  E40: REGISTAR_FACTURA.E40,
}

/** `solicitarSerie` (e, por extensão, `estenderSerie`). */
const SOLICITAR_SERIE: Record<string, string> = {
  E06: 'Contribuinte especificado no parâmetro <parâmetro> não aderiu à facturação electrónica no sistema da AGT.',
  E08: REGISTAR_FACTURA.E08,
  E30: 'Contribuinte especificado no parâmetro <parâmetro> não possui actividade registada no sistema da AGT.',
  E31: 'Código de série de numeração já se encontra em utilização para o contribuinte.',
  E32: 'Código de série mal construído: deverá conter o ano de emissão com 2 ou 4 dígitos.',
  E33: 'O ano da série tem de coincidir com o ano do sistema em solicitações anteriores a 15 de Dezembro.',
  E34: 'Série inexistente para o contribuinte.',
  E35: 'A série indicada destina-se a documentos de facturação não electrónicos.',
  E36: 'O Software de Facturação que está a emitir não coincide com o que criou a série.',
  E37: 'O tipo de documento a emitir não coincide com o tipo a que a série se destina.',
  E38: 'O ano de emissão do documento não coincide com o ano da série.',
  E39: REGISTAR_FACTURA.E39,
  E40: REGISTAR_FACTURA.E40,
  E48: 'Estabelecimento desconhecido: tem de estar previamente registado.',
  E49: 'O estabelecimento da extensão de série não coincide com o da criação original.',
}

/** `validarDocumento`. */
const VALIDAR_DOCUMENTO: Record<string, string> = {
  E44: 'O estado do documento não permite a acção de confirmação pelo adquirente.',
  E45: 'O estado do documento não permite a acção de rejeição pelo adquirente.',
  E47: 'Os campos "deductibleVATPercentage" e "nonDeductibleAmount" não podem ser especificados em simultâneo.',
}

const CATALOGO: Record<Servico, Record<string, string>> = {
  registarFactura: REGISTAR_FACTURA,
  obterEstado: ASSINATURAS,
  listarFacturas: LISTAR_FACTURAS,
  consultarFactura: ASSINATURAS,
  solicitarSerie: SOLICITAR_SERIE,
  listarSeries: ASSINATURAS,
  validarDocumento: VALIDAR_DOCUMENTO,
}

/**
 * A descrição de um código, para o serviço em que ele apareceu.
 *
 * Procura pela ordem: catálogo do serviço → erros de chamada → catálogo de
 * `registarFactura` (o mais completo, serve de fundo comum) → `null`.
 *
 * Devolve `null` e não uma frase inventada quando não conhece o código: a lista
 * de validações não é exaustiva e podem ser acrescentadas outras. Um código novo
 * é esperado, não é um defeito — e a descrição que a própria AGT mandar na
 * resposta vale mais do que qualquer coisa que esteja aqui.
 */
export function descreverErro(servico: Servico, codigo: string): string | null {
  const chave = codigo.trim().toUpperCase()
  return CATALOGO[servico]?.[chave] ?? CHAMADA[chave] ?? REGISTAR_FACTURA[chave] ?? null
}

/**
 * O mesmo, para os erros de chamada, onde o código HTTP desfaz a ambiguidade do
 * E96 — que com 422 quer dizer "ainda em processamento" e com 400 quer dizer
 * "erro de estrutura". São situações opostas: uma pede que se volte mais tarde,
 * a outra diz que repetir não resolve.
 */
export function descreverErroDeChamada(codigo: string, httpStatus: number): string | null {
  const chave = codigo.trim().toUpperCase()

  if (chave === 'E96') {
    return httpStatus === 400
      ? 'Erro na chamada: solicitação mal efectuada — erro de estrutura.'
      : 'Erro na chamada: solicitação ainda em processamento.'
  }

  return CHAMADA[chave] ?? null
}

/**
 * Vale a pena repetir a chamada?
 *
 * E96/422 (ainda em processamento), E97 (prematura) e E98 (demasiadas
 * solicitações) descrevem todos o mesmo: chegámos cedo de mais ou vezes de mais.
 * Qualquer outro código é um problema do conteúdo que enviámos, e repetir com o
 * mesmo conteúdo dá o mesmo erro — só gasta a quota que produz o E98.
 */
export function erroEhTransitorio(codigo: string, httpStatus: number): boolean {
  const chave = codigo.trim().toUpperCase()
  if (chave === 'E96') return httpStatus !== 400
  return chave === 'E97' || chave === 'E98'
}

/** Todos os códigos conhecidos, para testes e para o simulador. */
export function codigosConhecidos(servico: Servico): string[] {
  return Object.keys({ ...CATALOGO[servico], ...CHAMADA }).sort()
}
