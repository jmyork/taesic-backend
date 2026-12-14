/**
 * O gancho entre a emissão de um documento e a comunicação à AGT.
 *
 * ── O que este ficheiro decide ────────────────────────────────────────────────
 *
 * Todo o resto do módulo já sabia falar com a AGT. O que faltava era responder a
 * três perguntas que não são de integração, e que por isso ficaram por decidir:
 *
 *   1. QUANDO se comunica            → ao emitir, fora da transacção e sem esperar
 *   2. Com que OPÇÕES de mapeamento  → o que não se deriva da factura vem daqui
 *   3. O que acontece quando FALHA   → fica gravado, e a venda não dá por nada
 *
 * ── A regra que molda o resto: isto NUNCA pára uma venda ──────────────────────
 *
 * É a decisão de `cliente_agt.ts` levada até ao fim do caminho. Quem chama está a
 * meio de um fecho de venda, com o cliente à frente do balcão. Uma AGT lenta, um
 * certificado por renovar ou uma chave em falta não podem transformar-se num
 * documento por emitir — o documento é obrigatório quando a operação acontece, e
 * a comunicação tem uma segunda oportunidade (a varredura); a venda não tem.
 *
 * Por isso nada aqui lança para fora, e o que corre mal fica em `minfin_submissao`
 * (quando chegou a haver submissão) ou no log (quando nem isso). O que nunca
 * acontece é desaparecer em silêncio.
 *
 * ── E o interruptor ───────────────────────────────────────────────────────────
 *
 * `MINFIN_COMUNICAR_FACTURAS` está DESLIGADO por omissão, e é deliberado: um
 * servidor sem credenciais da AGT — que é o estado de todos, hoje — começaria a
 * acumular submissões recusadas a cada venda. Ligado, a emissão passa a comunicar,
 * e é a única coisa que muda.
 */

import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import Empresa from '#models/empresa'
import MinfinService from './minfin_service.js'
import {
  MapeamentoImpossivel,
  facturaParaDocumento,
  type OpcoesDeMapeamento,
} from '../mapeamento/factura_para_documento.js'
import { CredenciaisIndisponiveis } from '../repositorios/credenciais.js'
import { eTipoDeOperacao } from '../dominio/operacoes.js'

/* ── Ambiente ─────────────────────────────────────────────────────────────── */

/*
 * O mesmo leitor de `configuracao.ts`, e não o de lá.
 *
 * Não é descuido: `configuracao()` VALIDA tudo e lança quando falta uma
 * credencial. Estes interruptores têm de poder ser lidos ANTES disso — a pergunta
 * "isto está ligado?" tem de ter resposta num servidor onde a configuração está
 * incompleta, que é precisamente onde a resposta importa.
 */
function texto(nome: string): string | undefined {
  const valor = process.env[nome]
  return valor === undefined || valor.trim() === '' ? undefined : valor.trim()
}

/** A emissão comunica à AGT? Desligado por omissão. */
export function comunicacaoLigada(): boolean {
  const bruto = texto('MINFIN_COMUNICAR_FACTURAS')?.toLowerCase()
  return bruto === 'true' || bruto === '1' || bruto === 'sim'
}

/**
 * A partir de que data é que uma factura emitida conta para a varredura de
 * recuperação. Sem valor, não conta nenhuma.
 *
 * ⚠️ **Não tem omissão, e é a decisão mais consequente deste ficheiro.**
 *
 * A varredura procura facturas emitidas e ainda não comunicadas. Num sistema que
 * já facturou durante meses sem esta integração, isso é o arquivo inteiro — e a
 * primeira passagem despejaria meses de documentos na AGT, todos com data de
 * emissão passada, todos fora do prazo de comunicação. Não há como desfazer.
 *
 * Quem liga a integração escolhe a data e assume-a. Sem `MINFIN_COMUNICAR_DESDE`
 * a recuperação não corre e diz porquê; a comunicação na emissão, que só vê
 * documentos novos, não depende disto e corre na mesma.
 */
export function dataDeCorte(): DateTime | null {
  const bruto = texto('MINFIN_COMUNICAR_DESDE')
  if (bruto === undefined) return null

  const data = DateTime.fromISO(bruto)

  if (!data.isValid) {
    logger.error(
      { valor: bruto },
      '[minfin] MINFIN_COMUNICAR_DESDE não é uma data ISO (AAAA-MM-DD). A recuperação fica desligada.'
    )
    return null
  }

  return data.startOf('day')
}

/**
 * O que o mapeamento precisa de saber e não consegue derivar da factura.
 *
 * `codigoIsencao` vem da EMPRESA e não do ambiente: é uma afirmação legal sobre o
 * negócio daquele contribuinte — ao abrigo de que norma é que não liquida IVA — e
 * é a mesma coluna de onde sai a menção impressa no documento. As outras duas
 * descrevem a instalação, não o documento, e por isso são do ambiente.
 */
export function opcoesDeMapeamento(empresa: {
  codigo_isencao_iva: string | null
}): OpcoesDeMapeamento {
  const eac = texto('MINFIN_EAC_CODE')
  const operacao = texto('MINFIN_TIPO_OPERACAO')

  return {
    ...(eac ? { eacCode: eac } : {}),
    ...(empresa.codigo_isencao_iva ? { codigoIsencao: empresa.codigo_isencao_iva } : {}),
    /*
     * Um valor desconhecido é DESCARTADO aqui e não levado lá dentro: o
     * mapeamento lançaria `MapeamentoImpossivel` por causa de uma variável de
     * ambiente mal escrita, e o motivo ficaria registado factura a factura, como
     * se fosse um problema de cada documento. Descartado, entra o `TB` por
     * omissão e o mapeamento regista o aviso uma vez, onde pertence.
     */
    ...(operacao && eTipoDeOperacao(operacao) ? { tipoDeOperacao: operacao } : {}),
  }
}

/* ── Comunicar uma factura ────────────────────────────────────────────────── */

export type EstadoDaComunicacao =
  /** Já havia submissão que não pede repetição. Não se faz nada. */
  | 'ja-comunicada'
  /** Saiu, e a AGT aceitou-a na fila. O veredicto vem na varredura. */
  | 'submetida'
  /** A AGT respondeu e recusou. Repetir com o mesmo conteúdo dá o mesmo. */
  | 'recusada'
  /** Não houve resposta. A varredura volta a tentar. */
  | 'indisponivel'
  /** A factura não é comunicável como está (sem série, anulada, sem origem). */
  | 'impossivel'
  /** Falta configuração — da instalação, ou para aquele contribuinte. */
  | 'sem-credenciais'
  /** Qualquer outra coisa. Fica no log com o erro inteiro. */
  | 'erro'

export interface ResultadoDaComunicacao {
  estado: EstadoDaComunicacao
  factura_id: string
  company_alias: string
  submissao_id?: string
  motivo?: string
  /** Diferenças de arredondamento e aproximações do mapeamento. */
  avisos: string[]
}

/**
 * Mapeia uma factura já emitida e submete-a. Não lança — devolve o que aconteceu.
 *
 * Não consulta `comunicacaoLigada()`: faz o que lhe mandam. O interruptor é lido
 * por quem chama — o gancho da emissão e o comando — para que uma execução manual
 * continue possível num servidor onde a comunicação automática está desligada.
 */
export async function comunicarFactura(
  companyAlias: string,
  facturaId: string,
  servico: MinfinService = new MinfinService()
): Promise<ResultadoDaComunicacao> {
  const base = { factura_id: facturaId, company_alias: companyAlias, avisos: [] as string[] }

  try {
    /*
     * A verificação que torna isto idempotente.
     *
     * O gancho da emissão e a varredura chegam à mesma factura sempre que a
     * primeira submissão ficar `indisponivel` — é para isso que a varredura
     * existe. Sem esta pergunta, o mesmo documento saía duas vezes e a segunda
     * voltava com E09 ("já consta no repositório do sistema"), que parece uma
     * falha e não é.
     */
    if (await servico.comunicada(facturaId)) {
      return { ...base, estado: 'ja-comunicada' }
    }

    const empresa = await Empresa.findByOrFail('company_alias', companyAlias)

    const { documento, avisos } = await facturaParaDocumento(
      facturaId,
      companyAlias,
      opcoesDeMapeamento(empresa)
    )

    /*
     * Os avisos do mapeamento vão para o log ANTES da chamada.
     *
     * São diferenças entre o total interno e o comunicado — cêntimos de
     * arredondamento, quase sempre, mas é a única altura em que alguém as pode
     * ver. `minfin_submissao.avisos_json` guarda os do cliente, não estes.
     */
    if (avisos.length > 0) {
      logger.warn(
        { factura_id: facturaId, company_alias: companyAlias, avisos },
        '[minfin] avisos no mapeamento da factura'
      )
    }

    const { submissao, resultado } = await servico.registarFacturas(companyAlias, [
      { documento, factura_id: facturaId },
    ])

    if (resultado.ok) {
      return { ...base, avisos, estado: 'submetida', submissao_id: submissao.id }
    }

    return {
      ...base,
      avisos,
      estado: submissao.estado === 'indisponivel' ? 'indisponivel' : 'recusada',
      submissao_id: submissao.id,
      motivo: resultado.erros.map((e) => `${e.codigo}: ${e.descricao}`).join('; '),
    }
  } catch (erro: any) {
    /*
     * Três famílias, e a distinção existe porque a acção é diferente em cada uma:
     *
     *   impossivel      → o problema é daquele documento. Alguém tem de o ver.
     *   sem-credenciais → o problema é da instalação. Repetir não adianta nada.
     *   erro            → não sabemos. Fica o erro inteiro no log.
     */
    if (erro instanceof MapeamentoImpossivel) {
      logger.warn(
        { factura_id: facturaId, company_alias: companyAlias, motivo: erro.message },
        '[minfin] factura não comunicável'
      )

      return { ...base, estado: 'impossivel', motivo: erro.message }
    }

    if (erro instanceof CredenciaisIndisponiveis) {
      logger.warn(
        { factura_id: facturaId, company_alias: companyAlias, motivo: erro.message },
        '[minfin] sem credenciais para comunicar'
      )

      return { ...base, estado: 'sem-credenciais', motivo: erro.message }
    }

    logger.error(
      { err: erro, factura_id: facturaId, company_alias: companyAlias },
      '[minfin] falha ao comunicar a factura'
    )

    return { ...base, estado: 'erro', motivo: erro?.message ?? String(erro) }
  }
}

/**
 * O que a emissão chama: dispara e não espera.
 *
 * ── Porque é que não se espera ───────────────────────────────────────────────
 *
 * `MINFIN_TIMEOUT_MS` são 30 segundos por omissão. Aguardar aqui punha esses 30
 * segundos entre o "finalizar venda" e a resposta ao operador, com a fila a
 * andar. O documento já está gravado e é válido à hora a que foi emitido; do lado
 * da AGT a validação é assíncrona de qualquer maneira — esperar pela resposta não
 * dá a resposta que interessa, que é o veredicto, e esse vem na varredura.
 *
 * O `void` é explícito e o `catch` também: uma promessa rejeitada sem quem a
 * apanhe derruba o processo Node inteiro. `comunicarFactura()` não lança, mas
 * "não lança" é uma propriedade que se pode perder numa edição futura, e garanti-la
 * aqui custa uma linha.
 */
export function comunicarEmSegundoPlano(companyAlias: string, facturaId: string): void {
  if (!comunicacaoLigada()) return

  void comunicarFactura(companyAlias, facturaId).catch((erro: unknown) => {
    logger.error(
      { err: erro, factura_id: facturaId, company_alias: companyAlias },
      '[minfin] falha inesperada na comunicação em segundo plano'
    )
  })
}

/* ── A recuperação ────────────────────────────────────────────────────────── */

export interface ResumoDaRecuperacao {
  /** A data de corte em vigor, ou `null` se a recuperação não pôde correr. */
  corte: string | null
  consideradas: number
  submetidas: number
  /** Tudo o que não ficou submetido, com o motivo. Uma linha por factura. */
  falhas: ResultadoDaComunicacao[]
}

/**
 * A segunda oportunidade de cada factura: apanha o que a emissão não conseguiu
 * comunicar e volta a tentar.
 *
 * ⚠️ Cross-tenant, como a varredura de veredictos. É a razão de correr num
 * comando e não numa rota.
 *
 * **Sequencial de propósito.** Um `Promise.all()` sobre o lote abriria trinta
 * ligações simultâneas à AGT de cada vez que o cron dispara — e a documentação
 * deles tem um código de erro (E98) só para quem pergunta demasiadas vezes. O
 * lote é limitado e a passagem seguinte apanha o resto.
 *
 * Uma falha numa factura não pára as outras: são contribuintes diferentes, e um
 * sem credenciais não pode bloquear a facturação dos restantes.
 */
export async function comunicarPendentes(
  limite = 50,
  servico: MinfinService = new MinfinService()
): Promise<ResumoDaRecuperacao> {
  const corte = dataDeCorte()

  if (!corte) {
    return { corte: null, consideradas: 0, submetidas: 0, falhas: [] }
  }

  const pendentes = await servico.facturasPorComunicar(corte, limite)
  const falhas: ResultadoDaComunicacao[] = []
  let submetidas = 0

  for (const pendente of pendentes) {
    const resultado = await comunicarFactura(pendente.company_alias, pendente.factura_id, servico)

    // `ja-comunicada` não é falha nem submissão: é a corrida entre esta varredura
    // e o gancho da emissão, resolvida — e resolvê-la é o trabalho da guarda.
    if (resultado.estado === 'submetida') submetidas += 1
    else if (resultado.estado !== 'ja-comunicada') falhas.push(resultado)
  }

  return {
    corte: corte.toISODate(),
    consideradas: pendentes.length,
    submetidas,
    falhas,
  }
}
