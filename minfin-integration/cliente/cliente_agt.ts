/**
 * `ClienteAgt` — a classe que trata da integração.
 *
 * Um objecto, sete métodos, um por serviço com schema publicado no Portal do
 * Parceiro da AGT (v2). Monta o envelope, assina, valida localmente, envia com
 * autenticação Basic, e devolve sempre a mesma forma de resultado.
 *
 * ── A decisão que molda tudo o resto: isto NÃO lança por falha da AGT ─────────
 *
 * Um serviço do Estado em baixo, um timeout, um 429 — nada disso é uma excepção
 * neste código. São respostas, com o mesmo estatuto de uma resposta boa, e vêm
 * num `Resultado` que quem chama tem de abrir.
 *
 * A razão é a mesma que já está escrita em `app/repositories/nif_repository.ts`
 * deste projecto: quem chama isto está a meio de uma venda. Se a integração
 * lançar, o `try/catch` mais próximo decide o destino da factura — e o mais
 * próximo é quase sempre um que não sabe nada de facturação electrónica. Com um
 * `Resultado`, a decisão "gravar como pendente e tentar mais tarde" fica onde
 * tem de ficar, e o TypeScript obriga a tomá-la.
 *
 * Lança em dois casos, os dois de programação e não de operação: configuração
 * inválida (`configuracao.ts`) e assinatura pedida sem chave (`assinatura/jws.ts`).
 */

import { randomUUID } from 'node:crypto'
import { configuracao as lerConfiguracao, type ConfiguracaoMinfin } from '../configuracao.js'
import type {
  Documento,
  EnvelopeBase,
  LinhaDeDeducao,
  PedidoConsultarFactura,
  PedidoListarFacturas,
  PedidoListarSeries,
  PedidoObterEstado,
  PedidoRegistarFactura,
  PedidoSolicitarSerie,
  PedidoValidarDocumento,
  RespostaConsultarFactura,
  RespostaListarFacturas,
  RespostaListarSeries,
  RespostaObterEstado,
  RespostaSolicitarSerie,
  RespostaValidarDocumento,
  SoftwareInfo,
  SoftwareInfoDetalhe,
} from '../contratos/contratos.js'
import {
  descreverErro,
  descreverErroDeChamada,
  erroEhTransitorio,
  type Servico,
} from '../dominio/codigos_erro.js'
import type {
  AccaoAdquirente,
  EstadoSerie,
  RegimeDeSerie,
  TipoDeListagem,
} from '../dominio/estados.js'
import type { TipoDocumento } from '../dominio/tipos_documento.js'
import {
  JwsCompactoRs256,
  payloadConsultarFactura,
  payloadDocumento,
  payloadListarFacturas,
  payloadListarSeries,
  payloadObterEstado,
  payloadSoftware,
  payloadSolicitarSerie,
  payloadValidarDocumento,
  verificarComprimento,
  type EstrategiaDeAssinatura,
} from '../assinatura/jws.js'
import {
  lerErros,
  lerErrosDeEntrada,
  lerEstadoDaSubmissao,
  lerFacturaConsultada,
  lerListaDeFacturas,
  lerListaDeSeries,
  lerRequestId,
  lerResultadoDaSerie,
  lerValidacaoDeDocumento,
} from './normalizacao.js'
import { enviar, ErroDeTransporte } from '../transporte/http.js'
import {
  validarConsultarFactura,
  validarListarFacturas,
  validarListarSeries,
  validarObterEstado,
  validarRegistarFactura,
  validarSolicitarSerie,
  validarValidarDocumento,
  type Violacao,
} from '../validacao/regras.js'

/* ────────────────────────────────────────────────────────────────────────────
 * Resultado
 * ──────────────────────────────────────────────────────────────────────────── */

export interface ErroNormalizado {
  codigo: string
  /** A descrição da AGT quando ela mandou uma; a do catálogo quando não mandou. */
  descricao: string
  /** Caminho do campo, quando a falha foi apanhada localmente. */
  campo?: string
  documentNo?: string
  /** Vale a pena repetir a chamada mais tarde com o mesmo conteúdo? */
  transitorio: boolean
}

export type TipoDeFalhaDeChamada =
  /** O pedido nem chegou a sair: falhou a validação local. */
  | 'validacao-local'
  /** A AGT respondeu, e recusou. Repetir com o mesmo conteúdo dá o mesmo. */
  | 'recusado'
  /** Não houve resposta: rede, timeout, serviço em baixo. Repetir mais tarde. */
  | 'indisponivel'
  /** Houve resposta, mas não é a que a documentação descreve. */
  | 'resposta-invalida'

export interface Sucesso<T> {
  ok: true
  dados: T
  httpStatus: number
  duracaoMs: number
  avisos: string[]
  /** O que foi enviado — para gravar em `minfin_submissao`. */
  pedido: Record<string, unknown>
  /** O que voltou, tal como voltou. */
  respostaBruta: string
}

export interface Falha {
  ok: false
  tipo: TipoDeFalhaDeChamada
  erros: ErroNormalizado[]
  httpStatus: number | null
  duracaoMs: number
  avisos: string[]
  pedido: Record<string, unknown>
  respostaBruta: string | null
  /** Vale a pena repetir? Verdadeiro para `indisponivel` e erros transitórios. */
  repetivel: boolean
}

export type Resultado<T> = Sucesso<T> | Falha

/* ────────────────────────────────────────────────────────────────────────────
 * Cliente
 * ──────────────────────────────────────────────────────────────────────────── */

/** Um documento tal como o chamador o entrega: sem a assinatura, que é nossa. */
export type DocumentoParaRegisto = Omit<Documento, 'jwsDocumentSignature'>

export interface OpcoesDoCliente {
  configuracao?: ConfiguracaoMinfin
  assinatura?: EstrategiaDeAssinatura
  /** Injectável para os testes das regras que dependem da data (E33). */
  relogio?: () => Date
  /** Injectável para tornar os payloads reproduzíveis nos testes. */
  gerarId?: () => string
}

export class ClienteAgt {
  private readonly cfg: ConfiguracaoMinfin
  private readonly assinatura: EstrategiaDeAssinatura
  private readonly relogio: () => Date
  private readonly gerarId: () => string

  constructor(opcoes: OpcoesDoCliente = {}) {
    this.cfg = opcoes.configuracao ?? lerConfiguracao()
    this.assinatura = opcoes.assinatura ?? new JwsCompactoRs256()
    this.relogio = opcoes.relogio ?? (() => new Date())
    this.gerarId = opcoes.gerarId ?? randomUUID
  }

  /* ── Envelope ─────────────────────────────────────────────────────────── */

  /**
   * `softwareInfo`.
   *
   * `signatureVersion` só sai onde está documentado — a tabela de
   * `registarFactura`. Enviá-lo nos outros seis serviços seria acrescentar um
   * campo que nenhuma tabela deles prevê, e "campo não esperado" é uma rejeição
   * tão real como um campo em falta.
   *
   * De qualquer forma NUNCA entra no payload assinado: a página das assinaturas
   * lista três campos, e acrescentar um quarto faria a assinatura deixar de
   * verificar do outro lado.
   */
  private softwareInfo(avisos: string[], comVersaoDaAssinatura: boolean): SoftwareInfo {
    const { nome, versao, numeroCertificacao, versaoDaAssinatura } = this.cfg.software

    const detalhe: SoftwareInfoDetalhe = {
      productId: nome,
      productVersion: versao,
      softwareValidationNumber: numeroCertificacao,
      ...(comVersaoDaAssinatura ? { signatureVersion: versaoDaAssinatura } : {}),
    }

    const jws = this.assinatura.assinar(payloadSoftware(detalhe), this.cfg.chavePrivadaProdutor)
    this.avisarComprimento('jwsSoftwareSignature', jws, avisos)

    return { softwareInfoDetail: detalhe, jwsSoftwareSignature: jws }
  }

  private avisarComprimento(campo: string, valor: string, avisos: string[]): void {
    const diagnostico = verificarComprimento(valor)
    if (diagnostico.aviso) avisos.push(`${campo}: ${diagnostico.aviso}`)
  }

  /** O cabeçalho que os sete serviços partilham. */
  private envelope(avisos: string[], comVersaoDaAssinatura = false): EnvelopeBase {
    return {
      schemaVersion: this.cfg.schemaVersion,
      taxRegistrationNumber: this.cfg.nif,
      // Sem milissegundos: os exemplos oficiais usam as duas formas
      // (`2025-11-04T14:30:00Z` e `2025-10-28T18:51:10.178Z`), e a mais curta é
      // ISO 8601 válida nas duas leituras.
      submissionTimeStamp: this.relogio()
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z'),
      softwareInfo: this.softwareInfo(avisos, comVersaoDaAssinatura),
    }
  }

  private assinarChamada(payload: Record<string, unknown>, avisos: string[]): string {
    const jws = this.assinatura.assinar(payload, this.cfg.chavePrivadaEmissor)
    this.avisarComprimento('jwsSignature', jws, avisos)
    return jws
  }

  /**
   * Assina um documento com a chave do emissor, sobre os oito campos que a
   * documentação nomeia.
   *
   * Público de propósito: quem quiser guardar a assinatura junto da factura
   * interna, ou reconstruí-la para conferir uma submissão antiga, precisa disto
   * sem passar por uma chamada de rede.
   */
  assinarDocumento(documento: DocumentoParaRegisto, avisos: string[] = []): Documento {
    const jws = this.assinatura.assinar(
      payloadDocumento(documento, this.cfg.nif),
      this.cfg.chavePrivadaEmissor
    )

    this.avisarComprimento(`jwsDocumentSignature (${documento.documentNo})`, jws, avisos)

    return { ...documento, jwsDocumentSignature: jws }
  }

  /* ── Execução comum ───────────────────────────────────────────────────── */

  private falhaDeValidacao(
    violacoes: Violacao[],
    servico: Servico,
    pedido: Record<string, unknown>,
    avisos: string[]
  ): Falha {
    return {
      ok: false,
      tipo: 'validacao-local',
      httpStatus: null,
      duracaoMs: 0,
      avisos,
      pedido,
      respostaBruta: null,
      repetivel: false,
      erros: violacoes.map((v) => ({
        codigo: v.idError,
        // A frase local é mais útil que a do catálogo — diz o campo e o valor.
        // A do catálogo fica como fundo para os códigos sem frase própria.
        descricao: v.detalhe || descreverErro(servico, v.idError) || 'Erro de validação.',
        campo: v.campo,
        documentNo: v.documentNo,
        transitorio: false,
      })),
    }
  }

  /**
   * Faz a chamada e classifica a resposta.
   *
   * `interpretar` só corre quando o HTTP foi 2xx — assim cada serviço só escreve
   * a leitura do caso bom, e todo o tratamento de erro (rede, timeout, 4xx, 5xx,
   * corpo inesperado) está aqui uma vez só.
   */
  private async chamar<T>(
    servico: Servico,
    pedido: Record<string, unknown>,
    avisos: string[],
    interpretar: (corpo: unknown) => T | null
  ): Promise<Resultado<T>> {
    let resposta: Awaited<ReturnType<typeof enviar>>

    try {
      resposta = await enviar({
        // Sem barra final: os caminhos publicados no portal não a têm.
        url: `${this.cfg.baseUrl}/${servico}`,
        corpo: pedido,
        timeoutMs: this.cfg.timeoutMs,
        credenciais: { utilizador: this.cfg.utilizador, palavraPasse: this.cfg.palavraPasse },
      })
    } catch (erro) {
      const transporte = erro instanceof ErroDeTransporte ? erro : null

      return {
        ok: false,
        tipo: transporte?.tipo === 'resposta-nao-json' ? 'resposta-invalida' : 'indisponivel',
        httpStatus: null,
        duracaoMs: 0,
        avisos,
        pedido,
        respostaBruta: null,
        // Uma resposta que não é JSON não melhora por se repetir o pedido.
        repetivel: transporte?.tipo !== 'resposta-nao-json',
        erros: [
          {
            codigo: 'E99',
            descricao:
              transporte?.message ??
              'Não foi possível contactar o serviço de facturação electrónica.',
            transitorio: transporte?.tipo !== 'resposta-nao-json',
          },
        ],
      }
    }

    const base = {
      httpStatus: resposta.status,
      duracaoMs: resposta.duracaoMs,
      avisos,
      pedido,
      respostaBruta: resposta.corpoBruto,
    }

    if (resposta.status === 401 || resposta.status === 403) {
      return {
        ok: false,
        tipo: 'recusado',
        repetivel: false,
        erros: [
          {
            codigo: 'E99',
            descricao:
              `O serviço recusou as credenciais (HTTP ${resposta.status}). Confirme MINFIN_UTILIZADOR e ` +
              'MINFIN_PALAVRA_PASSE — são as credenciais de HTTP Basic pedidas por email a produtores.dfe.dcrr.agt@minfin.gov.ao.',
            transitorio: false,
          },
        ],
        ...base,
      }
    }

    if (resposta.status >= 200 && resposta.status < 300) {
      const dados = interpretar(resposta.corpo)

      if (dados === null) {
        return {
          ok: false,
          tipo: 'resposta-invalida',
          repetivel: false,
          erros: [
            {
              codigo: 'E99',
              descricao:
                `O serviço respondeu ${resposta.status} mas o corpo não tem a forma documentada para ${servico}. ` +
                'A resposta completa foi guardada para diagnóstico.',
              transitorio: false,
            },
          ],
          ...base,
        }
      }

      return { ok: true, dados, ...base }
    }

    return {
      ok: false,
      tipo: 'recusado',
      ...this.erroDeResposta(servico, resposta.status, resposta.corpo),
      ...base,
    }
  }

  /**
   * Extrai os erros de uma resposta não-2xx.
   *
   * Três formas possíveis, todas na documentação: `errorList` de
   * `registarFactura` (com `idError`/`documentNo`), `errorList` dos restantes
   * (com `errorCode`), e o `errorEntry` solto das respostas 400/422/429. Nenhuma
   * resposta traz as três, e é por isso que se tenta do mais específico para o
   * mais genérico.
   */
  private erroDeResposta(
    servico: Servico,
    status: number,
    corpo: unknown
  ): { erros: ErroNormalizado[]; repetivel: boolean } {
    const deEntrada = lerErrosDeEntrada((corpo as any)?.errorList)

    const brutos =
      deEntrada.length > 0
        ? deEntrada
        : lerErros((corpo as any)?.errorList ?? (corpo as any)?.errorEntry ?? corpo).map((e) => ({
            ...e,
            documentNo: null as string | null,
          }))

    if (brutos.length === 0) {
      return {
        repetivel: status === 429 || status >= 500,
        erros: [
          {
            codigo: 'E99',
            descricao: `O serviço respondeu ${status} sem detalhar o erro.`,
            transitorio: status === 429 || status >= 500,
          },
        ],
      }
    }

    const erros = brutos.map((e) => {
      const transitorio = erroEhTransitorio(e.errorCode, status)

      return {
        codigo: e.errorCode,
        descricao:
          e.errorDescription ||
          descreverErroDeChamada(e.errorCode, status) ||
          descreverErro(servico, e.errorCode) ||
          `Erro ${e.errorCode} devolvido pelo serviço.`,
        documentNo: e.documentNo ?? undefined,
        transitorio,
      }
    })

    return { erros, repetivel: erros.some((e) => e.transitorio) || status >= 500 }
  }

  /* ── registarFactura ──────────────────────────────────────────────────── */

  /**
   * Monta o pedido sem o enviar. Público para o simulador, para os testes e para
   * quem quiser inspeccionar exactamente o que vai sair antes de sair.
   */
  prepararRegisto(documentos: DocumentoParaRegisto[]): {
    pedido: PedidoRegistarFactura
    avisos: string[]
  } {
    const avisos: string[] = []
    const assinados = documentos.map((d) => this.assinarDocumento(d, avisos))

    return {
      pedido: {
        ...this.envelope(avisos, true),
        submissionUUID: this.gerarId(),
        numberOfEntries: assinados.length,
        documents: assinados,
      },
      avisos,
    }
  }

  /**
   * Submete documentos para registo.
   *
   * A chamada HTTP é síncrona, mas a VALIDAÇÃO não: a API valida só a estrutura
   * JSON, mete o documento numa fila e devolve logo um `requestID`. O veredicto
   * fiscal vem de `obterEstado`, mais tarde.
   */
  async registarFacturas(
    documentos: DocumentoParaRegisto[]
  ): Promise<Resultado<{ requestID: string }>> {
    const { pedido, avisos } = this.prepararRegisto(documentos)
    const violacoes = validarRegistarFactura(pedido, this.cfg)

    if (violacoes.length > 0) {
      return this.falhaDeValidacao(violacoes, 'registarFactura', pedido as any, avisos)
    }

    return this.chamar('registarFactura', pedido as any, avisos, (corpo) => {
      const requestID = lerRequestId(corpo)
      return requestID === null ? null : { requestID }
    })
  }

  /* ── obterEstado ──────────────────────────────────────────────────────── */

  async obterEstado(requestID: string): Promise<Resultado<RespostaObterEstado>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)

    const pedido: PedidoObterEstado = {
      ...envelope,
      requestID,
      jwsSignature: this.assinarChamada(
        payloadObterEstado({ taxRegistrationNumber: envelope.taxRegistrationNumber, requestID }),
        avisos
      ),
    }

    const violacoes = validarObterEstado(pedido, this.cfg)
    if (violacoes.length > 0)
      return this.falhaDeValidacao(violacoes, 'obterEstado', pedido as any, avisos)

    return this.chamar('obterEstado', pedido as any, avisos, lerEstadoDaSubmissao)
  }

  /* ── listarFacturas ───────────────────────────────────────────────────── */

  async listarFacturas(
    queryStartDate: string,
    queryEndDate: string,
    opcoes: { tipoListagem?: TipoDeListagem; page?: number; size?: number } = {}
  ): Promise<Resultado<RespostaListarFacturas>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)

    const pedido: PedidoListarFacturas = {
      ...envelope,
      submissionGUID: this.gerarId(),
      queryStartDate,
      queryEndDate,
      ...(opcoes.tipoListagem ? { tipoListagem: opcoes.tipoListagem } : {}),
      ...(opcoes.page !== undefined ? { page: opcoes.page } : {}),
      ...(opcoes.size !== undefined ? { size: opcoes.size } : {}),
      jwsSignature: this.assinarChamada(
        payloadListarFacturas({
          taxRegistrationNumber: envelope.taxRegistrationNumber,
          queryStartDate,
          queryEndDate,
          page: opcoes.page,
        }),
        avisos
      ),
    }

    const violacoes = validarListarFacturas(pedido, this.cfg)
    if (violacoes.length > 0)
      return this.falhaDeValidacao(violacoes, 'listarFacturas', pedido as any, avisos)

    return this.chamar('listarFacturas', pedido as any, avisos, lerListaDeFacturas)
  }

  /* ── consultarFactura ─────────────────────────────────────────────────── */

  async consultarFactura(documentNo: string): Promise<Resultado<RespostaConsultarFactura>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)

    const pedido: PedidoConsultarFactura = {
      ...envelope,
      submissionUUID: this.gerarId(),
      documentNo,
      jwsSignature: this.assinarChamada(
        payloadConsultarFactura({
          taxRegistrationNumber: envelope.taxRegistrationNumber,
          documentNo,
        }),
        avisos
      ),
    }

    const violacoes = validarConsultarFactura(pedido, this.cfg)
    if (violacoes.length > 0)
      return this.falhaDeValidacao(violacoes, 'consultarFactura', pedido as any, avisos)

    return this.chamar('consultarFactura', pedido as any, avisos, lerFacturaConsultada)
  }

  /* ── solicitarSerie ───────────────────────────────────────────────────── */

  /**
   * Pede uma série de numeração.
   *
   * ⚠️ Não se propõe o código da série — **a AGT atribui-o** e devolve-o em
   * `seriesFEResult.seriesCode`, com o intervalo de numeração autorizado. Quem
   * vier da v1.5 espera o contrário.
   */
  async solicitarSerie(dados: {
    seriesYear: number
    documentType: TipoDocumento
    /** `N` (normal) ou `C` (contingência). Omitido vale `N`. */
    seriesContingencyIndicator?: RegimeDeSerie
    /** Omitido, usa `MINFIN_ESTABELECIMENTO`. */
    establishmentNumber?: string
  }): Promise<Resultado<RespostaSolicitarSerie>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)

    const campos = {
      seriesYear: dados.seriesYear,
      documentType: dados.documentType,
      establishmentNumber: dados.establishmentNumber ?? this.cfg.estabelecimento,
      seriesContingencyIndicator: dados.seriesContingencyIndicator ?? ('N' as RegimeDeSerie),
    }

    const pedido: PedidoSolicitarSerie = {
      ...envelope,
      submissionUUID: this.gerarId(),
      ...campos,
      jwsSignature: this.assinarChamada(
        payloadSolicitarSerie({
          taxRegistrationNumber: envelope.taxRegistrationNumber,
          ...campos,
        }),
        avisos
      ),
    }

    const violacoes = validarSolicitarSerie(pedido, this.cfg, this.relogio())
    if (violacoes.length > 0)
      return this.falhaDeValidacao(violacoes, 'solicitarSerie', pedido as any, avisos)

    return this.chamar('solicitarSerie', pedido as any, avisos, lerResultadoDaSerie)
  }

  /* ── listarSeries ─────────────────────────────────────────────────────── */

  async listarSeries(
    filtros: {
      seriesCode?: string
      seriesYear?: number
      documentType?: TipoDocumento
      seriesStatus?: EstadoSerie
      establishmentNumber?: string
    } = {}
  ): Promise<Resultado<RespostaListarSeries>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)
    const establishmentNumber = filtros.establishmentNumber ?? this.cfg.estabelecimento

    const pedido: PedidoListarSeries = {
      ...envelope,
      establishmentNumber,
      ...(filtros.seriesCode ? { seriesCode: filtros.seriesCode } : {}),
      ...(filtros.seriesYear !== undefined ? { seriesYear: filtros.seriesYear } : {}),
      ...(filtros.documentType ? { documentType: filtros.documentType } : {}),
      ...(filtros.seriesStatus ? { seriesStatus: filtros.seriesStatus } : {}),
      jwsSignature: this.assinarChamada(
        payloadListarSeries({
          taxRegistrationNumber: envelope.taxRegistrationNumber,
          establishmentNumber,
        }),
        avisos
      ),
    }

    const violacoes = validarListarSeries(pedido, this.cfg)
    if (violacoes.length > 0)
      return this.falhaDeValidacao(violacoes, 'listarSeries', pedido as any, avisos)

    return this.chamar('listarSeries', pedido as any, avisos, lerListaDeSeries)
  }

  /* ── validarDocumento ─────────────────────────────────────────────────── */

  /**
   * Confirmar ou rejeitar, como ADQUIRENTE, um documento emitido em nosso nome —
   * e, opcionalmente, declarar que parte do IVA é dedutível.
   *
   * É o único dos sete serviços em que o NIF do envelope é o de quem COMPRA, não
   * o de quem emite. Numa instalação multi-empresa, o `ClienteAgt` tem de ser
   * construído com a configuração da empresa ADQUIRENTE — ver `MinfinService`.
   *
   * Substitui o `confirmarRejeitarDocumento` da v1.5.
   */
  async validarDocumento(
    documentNo: string,
    action: AccaoAdquirente,
    deducao: {
      deductAllVAT?: 'AD' | 'ND' | 'LD'
      deductibleVATLines?: LinhaDeDeducao[]
      deductibleVATPercentage?: string
      nonDeductibleAmount?: string
    } = {}
  ): Promise<Resultado<RespostaValidarDocumento>> {
    const avisos: string[] = []
    const envelope = this.envelope(avisos)

    const pedido: PedidoValidarDocumento = {
      ...envelope,
      documentNo,
      action,
      ...deducao,
      jwsSignature: this.assinarChamada(
        payloadValidarDocumento({
          taxRegistrationNumber: envelope.taxRegistrationNumber,
          documentNo,
        }),
        avisos
      ),
    }

    const violacoes = validarValidarDocumento(pedido, this.cfg)
    if (violacoes.length > 0) {
      return this.falhaDeValidacao(violacoes, 'validarDocumento', pedido as any, avisos)
    }

    return this.chamar('validarDocumento', pedido as any, avisos, lerValidacaoDeDocumento)
  }
}
