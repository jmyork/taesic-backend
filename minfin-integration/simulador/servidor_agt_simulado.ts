/**
 * Um servidor que finge ser a AGT.
 *
 * ── Porque é que isto continua a ser o primeiro ficheiro a existir ────────────
 *
 * Porque os endereços reais existem — `sifphml.minfin.gov.ao` para homologação e
 * `sifp.minfin.gov.ao` para produção — mas as CREDENCIAIS não. A autenticação é
 * HTTP Basic com um utilizador e uma palavra-passe que a AGT entrega por email,
 * depois de um pedido formal com o nome e o NIF da empresa. Sem isso, todas as
 * chamadas param no 401.
 *
 * Com o duplo, o caminho inteiro é exercitável hoje: montar o envelope, assinar,
 * validar, serializar, autenticar, atravessar um socket, ler a resposta,
 * classificar o erro. O que fica por provar é só o que depende do servidor
 * deles — e está listado no fim do `README.md`.
 *
 * ── O que este simulador NÃO é ───────────────────────────────────────────────
 *
 * Não é uma reimplementação do SIGT. Não verifica assinaturas, não tem
 * repositório de documentos, não sabe se um NIF existe. Reproduz FORMAS de
 * resposta e MODOS DE FALHA — que é exactamente o que o cliente tem de saber
 * distinguir.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Cenario =
  /** 200 com a forma normativa (a das tabelas de composição). */
  | 'sucesso'
  /** 200 com as grafias alternativas que os exemplos da documentação usam. */
  | 'sucesso-forma-de-exemplo'
  /** 400 com `errorList` — rejeição de conteúdo do registarFactura. */
  | 'erro-de-validacao'
  /** 401 — credenciais de Basic recusadas. */
  | 'credenciais-invalidas'
  /** 422 E95 — "NIF emissor diferente". */
  | 'nif-diferente'
  /** 422 E97 — "solicitação prematura". */
  | 'prematura'
  /** 422 E96 — "solicitação ainda em processamento". */
  | 'em-processamento'
  /** 429 E98 — "demasiadas solicitações repetidas". */
  | 'demasiadas-solicitacoes'
  /** 400 E96 — "solicitação mal efectuada, erro de estrutura". */
  | 'erro-de-estrutura'
  /** 400 E93 — documento desconhecido (consultarFactura). */
  | 'documento-desconhecido'
  /** 500 sem corpo. */
  | 'avaria'
  /** 200 com HTML — o que um portal cativo ou uma página de erro devolve. */
  | 'corpo-nao-json'
  /** Aceita a ligação e nunca responde. */
  | 'sem-resposta'

export interface ChamadaRecebida {
  servico: string
  metodo: string
  url: string
  cabecalhos: Record<string, string | string[] | undefined>
  corpoBruto: string
  corpo: any
  trouxeCorpo: boolean
  /** O `Authorization` decifrado, para os cenários poderem verificá-lo. */
  autenticacao: { utilizador: string; palavraPasse: string } | null
}

export interface OpcoesDoSimulador {
  cenario?: Cenario
  /**
   * Quantas chamadas a `obterEstado` respondem `resultCode: 8` antes de o
   * processamento "terminar". Modela a validação diferida, que é a parte do
   * fluxo mais fácil de implementar mal.
   */
  ciclosDeProcessamento?: number
  /** O `resultCode` final de `obterEstado` depois dos ciclos acima. */
  resultadoFinal?: 0 | 1 | 2 | 9
  /** Documentos a devolver como inválidos no estado final. */
  documentosInvalidos?: string[]
  /** `resultCode` de `solicitarSerie`. */
  resultadoDaSerie?: 0 | 1
}

const SERVICOS = new Set([
  'registarFactura',
  'obterEstado',
  'listarFacturas',
  'consultarFactura',
  'solicitarSerie',
  'listarSeries',
  'validarDocumento',
])

/** O prefixo dos endpoints publicados: `<host>/sigt/fe/v1/<servico>`. */
export const PREFIXO = '/sigt/fe/v1'

function lerBasic(cabecalho: string | undefined): ChamadaRecebida['autenticacao'] {
  if (!cabecalho?.startsWith('Basic ')) return null

  const [utilizador, ...resto] = Buffer.from(cabecalho.slice(6), 'base64')
    .toString('utf8')
    .split(':')

  // A palavra-passe pode conter `:` — só o primeiro separa.
  return { utilizador, palavraPasse: resto.join(':') }
}

export class ServidorAgtSimulado {
  private servidor: Server | null = null
  private opcoes: Required<OpcoesDoSimulador>
  private chamadasPorRequestId = new Map<string, number>()

  readonly chamadas: ChamadaRecebida[] = []

  constructor(opcoes: OpcoesDoSimulador = {}) {
    this.opcoes = {
      cenario: opcoes.cenario ?? 'sucesso',
      ciclosDeProcessamento: opcoes.ciclosDeProcessamento ?? 0,
      resultadoFinal: opcoes.resultadoFinal ?? 0,
      documentosInvalidos: opcoes.documentosInvalidos ?? [],
      resultadoDaSerie: opcoes.resultadoDaSerie ?? 1,
    }
  }

  configurar(opcoes: OpcoesDoSimulador): void {
    this.opcoes = { ...this.opcoes, ...opcoes }
  }

  limparRegisto(): void {
    this.chamadas.length = 0
    this.chamadasPorRequestId.clear()
  }

  /** Arranca em porta efémera e devolve a base URL a pôr em `MINFIN_BASE_URL`. */
  iniciar(): Promise<string> {
    return new Promise((resolver) => {
      this.servidor = createServer((req, res) => void this.tratar(req, res))
      this.servidor.listen(0, '127.0.0.1', () => {
        const { port } = this.servidor!.address() as AddressInfo
        resolver(`http://127.0.0.1:${port}${PREFIXO}`)
      })
    })
  }

  parar(): Promise<void> {
    return new Promise((resolver) => {
      if (!this.servidor) return resolver()
      this.servidor.closeAllConnections?.()
      this.servidor.close(() => resolver())
      this.servidor = null
    })
  }

  private async tratar(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const pedacos: Buffer[] = []
    for await (const pedaco of req) pedacos.push(pedaco as Buffer)

    const corpoBruto = Buffer.concat(pedacos).toString('utf8')
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const servico = url.pathname.split('/').filter(Boolean).pop() ?? ''

    let corpo: any = null
    if (corpoBruto.trim() !== '') {
      try {
        corpo = JSON.parse(corpoBruto)
      } catch {
        corpo = null
      }
    }

    this.chamadas.push({
      servico,
      metodo: req.method ?? '',
      url: req.url ?? '',
      cabecalhos: req.headers,
      corpoBruto,
      corpo,
      trouxeCorpo: corpoBruto.trim() !== '',
      autenticacao: lerBasic(req.headers.authorization),
    })

    if (this.opcoes.cenario === 'sem-resposta') return

    /*
     * O portão de autenticação vem ANTES de tudo o resto — como num servidor a
     * sério. Sem `Authorization`, nenhum serviço responde, e é isso que prova
     * que o cliente o envia em todas as chamadas e não só nalgumas.
     */
    const autenticacao = this.chamadas.at(-1)!.autenticacao

    if (!autenticacao || this.opcoes.cenario === 'credenciais-invalidas') {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="SIGT"' })
      res.end()
      return
    }

    if (!SERVICOS.has(servico)) {
      return this.responder(res, 404, {
        errorEntry: { errorCode: 'E99', errorDescription: `Serviço desconhecido: ${servico}` },
      })
    }

    switch (this.opcoes.cenario) {
      case 'corpo-nao-json':
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end('<html><body>503 Service Unavailable</body></html>')
        return

      case 'avaria':
        res.writeHead(500)
        res.end()
        return

      case 'nif-diferente':
        return this.responder(res, 422, {
          errorEntry: {
            errorCode: 'E95',
            errorDescription: 'erro na chamada, NIF emissor diferente',
          },
        })

      case 'prematura':
        return this.responder(res, 422, {
          errorEntry: {
            errorCode: 'E97',
            errorDescription: 'erro na chamada, solicitação prematura',
          },
        })

      case 'em-processamento':
        return this.responder(res, 422, {
          errorEntry: {
            errorCode: 'E96',
            errorDescription: 'erro na chamada, solicitação ainda em processamento',
          },
        })

      case 'demasiadas-solicitacoes':
        return this.responder(res, 429, {
          errorEntry: {
            errorCode: 'E98',
            errorDescription: 'erro na chamada, demasiadas solicitações repetidas',
          },
        })

      case 'erro-de-estrutura':
        return this.responder(res, 400, {
          errorEntry: {
            errorCode: 'E96',
            errorDescription: 'solicitação mal efectuada – erro de estrutura',
          },
        })

      case 'documento-desconhecido':
        return this.responder(res, 400, {
          errorList: [
            {
              idError: 'E93',
              descriptionError: `Documento desconhecido (${corpo?.documentNo ?? ''})`,
            },
          ],
        })

      case 'erro-de-validacao':
        return this.responder(res, 400, {
          errorList: [
            {
              idError: 'E05',
              descriptionError:
                'Número fiscal do emissor especificado no parâmetro taxRegistrationNumber (5001636863) não possui actividade registada no sistema da AGT.',
            },
            {
              idError: 'E22',
              descriptionError:
                'Valor total de impostos do documento "taxPayable" (100,00) não corresponde à soma dos impostos de todas as linhas (70,00)',
              documentNo: corpo?.documents?.[0]?.documentNo ?? 'FT FT6325S2C/10006',
            },
          ],
        })

      case 'sucesso':
      case 'sucesso-forma-de-exemplo':
        return this.responderComSucesso(res, servico, corpo)
    }
  }

  private responderComSucesso(res: ServerResponse, servico: string, corpo: any): void {
    const formaDeExemplo = this.opcoes.cenario === 'sucesso-forma-de-exemplo'

    switch (servico) {
      case 'registarFactura':
        // A v2 devolve sempre `errorList`, vazio no caso bom.
        return this.responder(res, 200, { requestID: '202500000010689', errorList: [] })

      case 'obterEstado': {
        const requestID = String(corpo?.requestID ?? '')
        const jaFeitas = this.chamadasPorRequestId.get(requestID) ?? 0
        this.chamadasPorRequestId.set(requestID, jaFeitas + 1)

        // A v2 devolve os campos à raiz; a v1.5 embrulhava-os em `statusResult`.
        const embrulhar = (corpoDaResposta: object) =>
          formaDeExemplo ? { statusResult: corpoDaResposta } : corpoDaResposta

        if (jaFeitas < this.opcoes.ciclosDeProcessamento) {
          // resultCode 8 e SEM documentStatusList — é o que a documentação manda.
          return this.responder(res, 200, embrulhar({ requestID, resultCode: 8 }))
        }

        const invalidos = this.opcoes.documentosInvalidos

        return this.responder(
          res,
          200,
          embrulhar({
            requestID,
            resultCode: this.opcoes.resultadoFinal,
            taxRegistrationNumber: corpo?.taxRegistrationNumber ?? null,
            successRequestID: this.opcoes.resultadoFinal === 0 ? requestID : null,
            documentStatusList: [
              {
                documentNo: 'FT FT6325S2C/10006',
                documentStatus: invalidos.includes('FT FT6325S2C/10006') ? 'I' : 'V',
              },
              ...invalidos.map((documentNo) => ({
                documentNo,
                documentStatus: 'I',
                errorList: [
                  {
                    errorCode: 'E22',
                    errorDescription: 'Total de impostos não corresponde à soma das linhas',
                  },
                ],
              })),
            ],
          })
        )
      }

      case 'listarFacturas':
        return this.responder(res, 200, {
          documentResultCount: 2,
          documentResultList: [
            {
              documentInfo: {
                supplierTaxRegistrationNumber: '5001636863',
                documentNo: 'FT FT6325S2C/10006',
                documentStatus: 'N',
                rejectedDocumentNo: null,
                documentDate: '2025-11-04',
                documentType: 'FT',
                systemEntryDate: '2025-11-04T11:15:30',
                paymentReceipt: null,
                documentTotals: { taxPayable: 70, netTotal: 500, grossTotal: 570 },
                withholdingTaxList: [],
              },
              referenceList: null,
              paymentList: null,
              customerAcceptance: 'V',
            },
            {
              documentInfo: {
                supplierTaxRegistrationNumber: '5001636863',
                documentNo: 'FT FT6325S2C/10007',
                documentStatus: 'N',
                documentDate: '2025-11-05',
                documentType: 'FT',
                systemEntryDate: '2025-11-05T09:00:00',
                documentTotals: { taxPayable: 0, netTotal: 15000, grossTotal: 15000 },
              },
              customerAcceptance: 'N',
            },
          ],
        })

      case 'consultarFactura':
        return this.responder(
          res,
          200,
          formaDeExemplo
            ? {
                // A forma do exemplo da própria página: `document` no singular.
                documentNo: corpo?.documentNo ?? 'FT FT6325S2C/10006',
                documentStatus: 'V',
                document: { documentNo: corpo?.documentNo, documentType: 'FT', hash: 'XXXXXXXXX' },
              }
            : {
                documentNo: corpo?.documentNo ?? 'FT FT6325S2C/10006',
                validationStatus: 'V',
                customerAcceptance: 'N',
                documents: [
                  {
                    documentNo: corpo?.documentNo ?? 'FT FT6325S2C/10006',
                    documentStatus: 'N',
                    documentType: 'FT',
                    documentDate: '2025-11-04',
                    hash: 'XXXXXXXXX',
                  },
                ],
                referenceList: null,
                paymentList: null,
              }
        )

      case 'solicitarSerie':
        return this.responder(res, 200, {
          resultCode: this.opcoes.resultadoDaSerie,
          errorList: [],
          seriesFEResult:
            this.opcoes.resultadoDaSerie === 1
              ? {
                  seriesCode: 'LD6325S2042N',
                  authorizedQuantity: '999999999999',
                  firstDocumentNo: '1',
                  lastDocumentNo: '999999999999',
                }
              : null,
        })

      case 'listarSeries': {
        const serie = {
          seriesCode: 'FT6325S2042N',
          seriesYear: 2025,
          documentType: 'FT',
          seriesStatus: 'U',
          seriesCreationDate: '2025-01-01',
          firstDocumentApproved: '1',
          lastDocumentApproved: '999999999999',
          firstDocumentCreated: 'FT FT6325S2C/10006',
          lastDocumentCreated: 'FT FT6325S2C/10009',
          invoicingMethod: 'FESF',
          seriesContingencyIndicator: 'N',
        }

        // `seriresInfo` é a grafia do exemplo oficial — com um `r` a mais.
        return this.responder(
          res,
          200,
          formaDeExemplo
            ? { resultCode: 1, seriesResultCount: 1, seriresInfo: [serie] }
            : { resultCode: 1, seriesResultCount: 1, seriesInfo: [serie] }
        )
      }

      case 'validarDocumento': {
        const accao = corpo?.action === 'R' ? 'R' : 'C'
        return this.responder(res, 200, {
          actionResultCode: `${accao}_OK`,
          documentStatusCode: accao === 'C' ? 'S_C' : 'S_RJ',
          errorList: [],
        })
      }

      default:
        return this.responder(res, 404, {})
    }
  }

  private responder(res: ServerResponse, status: number, corpo: unknown): void {
    const texto = JSON.stringify(corpo)
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(texto)),
    })
    res.end(texto)
  }
}
