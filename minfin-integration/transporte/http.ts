/**
 * O transporte.
 *
 * ── O que a v2 simplificou ────────────────────────────────────────────────────
 *
 * **Os doze serviços são POST.** O PDF v1.5 definia quatro deles como `GET` com
 * um corpo JSON — uma combinação que o `fetch()` do Node recusa
 * (`TypeError: Request with GET/HEAD method cannot have body`, porque a
 * especificação do Fetch a proíbe) e que a infra-estrutura real descarta com
 * frequência. Isso desapareceu, e com ele as três estratégias de contorno que
 * existiam aqui.
 *
 * ── O que a v2 acrescentou ────────────────────────────────────────────────────
 *
 * **Autenticação.** O PDF não descrevia mecanismo nenhum — dizia só
 * "autenticação e autorização, com criptografia" e nenhum exemplo trazia
 * cabeçalho de autorização. A v2 é explícita: HTTP Basic em todas as chamadas,
 * com credenciais pedidas por email à AGT.
 *
 * ── Porque é que continua a usar `node:http` e não `fetch()` ──────────────────
 *
 * Já não é por causa do corpo em GET. É pelo controlo do tempo: o `timeout` é
 * aplicado em dois sítios que cobrem coisas diferentes — o `req.setTimeout` mede
 * inactividade do socket, e o temporizador explícito mede o pedido inteiro. Um
 * servidor que envie um byte de dez em dez segundos nunca dispara o primeiro e
 * fica pendurado para sempre sem o segundo.
 */

import { request as pedidoHttp } from 'node:http'
import { request as pedidoHttps } from 'node:https'

export type TipoDeFalha = 'timeout' | 'rede' | 'resposta-nao-json'

export class ErroDeTransporte extends Error {
  constructor(
    readonly tipo: TipoDeFalha,
    mensagem: string,
    readonly causa?: unknown
  ) {
    super(mensagem)
    this.name = 'ErroDeTransporte'
  }
}

export interface RespostaHttp {
  status: number
  /** O corpo já em JSON, ou `null` se a resposta veio vazia. */
  corpo: unknown
  /** O corpo tal como chegou — o que se guarda para auditoria. */
  corpoBruto: string
  cabecalhos: Record<string, string | string[] | undefined>
  duracaoMs: number
}

export interface Credenciais {
  utilizador: string
  palavraPasse: string
}

export interface OpcoesDeEnvio {
  url: string
  corpo: Record<string, unknown>
  timeoutMs: number
  credenciais: Credenciais
  cabecalhosExtra?: Record<string, string>
}

/** `Authorization: Basic base64(utilizador:palavraPasse)`. */
export function cabecalhoBasic({ utilizador, palavraPasse }: Credenciais): string {
  return `Basic ${Buffer.from(`${utilizador}:${palavraPasse}`, 'utf8').toString('base64')}`
}

function executar(
  url: URL,
  corpoSerializado: string,
  cabecalhos: Record<string, string>,
  timeoutMs: number
): Promise<RespostaHttp> {
  const inicio = Date.now()
  const pedir = url.protocol === 'https:' ? pedidoHttps : pedidoHttp

  return new Promise<RespostaHttp>((resolver, rejeitar) => {
    let resolvido = false

    const terminar = (accao: () => void) => {
      if (resolvido) return
      resolvido = true
      clearTimeout(cronometro)
      accao()
    }

    const req = pedir(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: cabecalhos,
      },
      (res) => {
        const pedacos: Buffer[] = []
        res.on('data', (p: Buffer) => pedacos.push(p))

        res.on('end', () =>
          terminar(() => {
            const corpoBruto = Buffer.concat(pedacos).toString('utf8')
            let corpo: unknown = null

            if (corpoBruto.trim() !== '') {
              try {
                corpo = JSON.parse(corpoBruto)
              } catch (erro) {
                rejeitar(
                  new ErroDeTransporte(
                    'resposta-nao-json',
                    `O serviço respondeu ${res.statusCode} com um corpo que não é JSON (${corpoBruto.length} bytes).`,
                    erro
                  )
                )
                return
              }
            }

            resolver({
              status: res.statusCode ?? 0,
              corpo,
              corpoBruto,
              cabecalhos: res.headers,
              duracaoMs: Date.now() - inicio,
            })
          })
        )

        res.on('error', (erro) =>
          terminar(() =>
            rejeitar(new ErroDeTransporte('rede', 'A leitura da resposta falhou.', erro))
          )
        )
      }
    )

    const cronometro = setTimeout(() => {
      terminar(() => {
        req.destroy()
        rejeitar(
          new ErroDeTransporte('timeout', `O serviço não respondeu dentro de ${timeoutMs} ms.`)
        )
      })
    }, timeoutMs)

    req.setTimeout(timeoutMs, () => req.destroy())

    req.on('error', (erro: NodeJS.ErrnoException) =>
      terminar(() =>
        rejeitar(
          new ErroDeTransporte(
            erro.code === 'ECONNRESET' || erro.code === 'ETIMEDOUT' ? 'timeout' : 'rede',
            `Não foi possível contactar o serviço (${erro.code ?? erro.message}).`,
            erro
          )
        )
      )
    )

    req.write(corpoSerializado)
    req.end()
  })
}

export async function enviar(opcoes: OpcoesDeEnvio): Promise<RespostaHttp> {
  const url = new URL(opcoes.url)
  const corpoSerializado = JSON.stringify(opcoes.corpo)

  const cabecalhos: Record<string, string> = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(corpoSerializado)),
    'Authorization': cabecalhoBasic(opcoes.credenciais),
    ...opcoes.cabecalhosExtra,
  }

  return executar(url, corpoSerializado, cabecalhos, opcoes.timeoutMs)
}
