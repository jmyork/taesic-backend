import { BaseCommand, flags } from '@adonisjs/core/ace'
import MinfinService from '../servicos/minfin_service.js'
import {
  comunicacaoLigada,
  comunicarPendentes,
  dataDeCorte,
} from '../servicos/comunicacao_de_facturas.js'

/**
 * A rotina que fecha o ciclo da facturação electrónica. Tem duas metades.
 *
 * ── Metade 1: o que foi emitido e não chegou lá (`--etapa=envio`) ─────────────
 *
 * A comunicação acontece na emissão, em segundo plano
 * (`servicos/comunicacao_de_facturas.ts`). Entre a emissão e a chamada há tudo o
 * que pode correr mal sem ninguém ver: a AGT em baixo, a rede cortada, o processo
 * reiniciado a meio, a integração ainda desligada quando o documento saiu.
 *
 * Cada um desses casos é uma factura entregue ao cliente e nunca comunicada — e o
 * lado de dentro correu bem, portanto ninguém fica a saber. Esta metade é o que
 * transforma "a comunicação falhou" em "a comunicação é para trás".
 *
 * ── Metade 2: o veredicto do que já lá está (`--etapa=estado`) ────────────────
 *
 * `registarFactura` é assíncrono: devolve um `requestID` e o veredicto vem
 * depois, de quem PERGUNTAR. A AGT não avisa ninguém — não há callback, não há
 * webhook, não há nada no Blueprint que aponte para o nosso lado.
 *
 * Sem esta varredura, cada submissão fica "aceite" para sempre e ninguém sabe se
 * as facturas passaram. Não é um relatório em falta: é a diferença entre ter
 * facturado e ter facturado validamente.
 *
 * ── Como correr ───────────────────────────────────────────────────────────────
 *
 *     node ace minfin:sincronizar                 # as duas metades
 *     node ace minfin:sincronizar --etapa=envio   # só comunicar o que falta
 *     node ace minfin:sincronizar --etapa=estado  # só perguntar veredictos
 *     node ace minfin:sincronizar --limite=200
 *     node ace minfin:sincronizar --simular
 *
 * A primeira metade depende de dois interruptores, e cala-se a dizer porquê
 * quando lhe faltam: `MINFIN_COMUNICAR_FACTURAS` (a mesma que liga a comunicação
 * na emissão) e `MINFIN_COMUNICAR_DESDE` (a data de corte, sem a qual a primeira
 * passagem despejaria o arquivo inteiro na AGT).
 *
 * Por cron externo, como `estoque:check-alertas` e `empresa:clean:expired`. De
 * cinco em cinco minutos é um ponto de partida razoável: quem decide o ritmo
 * real é a coluna `proxima_consulta_em` de cada submissão (recuo exponencial até
 * uma hora, ver `minfin_repository.proximaTentativa`), e esta varredura só toca
 * nas que já estão vencidas. Correr mais vezes não faz mais chamadas à AGT.
 *
 * ⚠️ Este comando é CROSS-TENANT de propósito — percorre as submissões de todas
 * as empresas. É o oposto do resto do módulo, e é a razão de ser um comando e
 * não uma rota.
 */
export default class SincronizarMinfin extends BaseCommand {
  static commandName = 'minfin:sincronizar'
  static description =
    'Comunica à AGT as facturas emitidas que ainda lá não estão, e pergunta o veredicto das que já foram submetidas'

  static options = { startApp: true }

  @flags.number({
    description: 'Quantas facturas comunicar e quantas submissões consultar nesta passagem',
    default: 50,
  })
  declare limite: number

  @flags.boolean({
    description: 'Mostra o que seria enviado e consultado, sem chamar a AGT',
    default: false,
  })
  declare simular: boolean

  @flags.string({
    description: 'Que metade correr: tudo | envio | estado',
    default: 'tudo',
  })
  declare etapa: string

  async run() {
    const service = new MinfinService()

    if (!['tudo', 'envio', 'estado'].includes(this.etapa)) {
      this.logger.error(
        `--etapa tem de ser "tudo", "envio" ou "estado" (recebido: "${this.etapa}").`
      )
      this.exitCode = 1
      return
    }

    if (this.etapa !== 'estado') await this.enviar(service)
    if (this.etapa !== 'envio') await this.consultar(service)
  }

  /**
   * Primeira metade: o que foi emitido e ainda não chegou à AGT.
   *
   * Corre ANTES da consulta de veredictos, e a ordem importa pouco no resultado
   * mas muito na leitura: o que sai nesta passagem só terá veredicto na próxima,
   * e ver "submetidas: 3" seguido de "consultadas: 0" é mais claro do que o
   * contrário.
   */
  private async enviar(service: MinfinService) {
    if (!comunicacaoLigada()) {
      this.logger.info(
        'Comunicação de facturas desligada (MINFIN_COMUNICAR_FACTURAS). Nada foi enviado.'
      )
      return
    }

    const corte = dataDeCorte()

    if (!corte) {
      /*
       * Não é um aviso a pedir para ser calado: sem corte esta metade não corre,
       * e quem montou o cron tem de saber que metade do ciclo está parada. A
       * razão de não haver omissão está em `comunicacao_de_facturas.dataDeCorte()`.
       */
      this.logger.warning(
        'MINFIN_COMUNICAR_DESDE não está definida: a recuperação de facturas por comunicar não corre. ' +
          'Defina a data (AAAA-MM-DD) a partir da qual as facturas emitidas devem ser comunicadas.'
      )
      return
    }

    if (this.simular) {
      const pendentes = await service.facturasPorComunicar(corte, this.limite)

      if (pendentes.length === 0) {
        this.logger.info(`Nenhuma factura por comunicar desde ${corte.toISODate()}.`)
        return
      }

      this.logger.info(`${pendentes.length} factura(s) seriam comunicadas:`)
      for (const p of pendentes) {
        this.logger.info(`  ${p.referencia ?? p.factura_id}  (${p.company_alias})`)
      }
      return
    }

    const { consideradas, submetidas, falhas } = await comunicarPendentes(this.limite, service)

    if (consideradas === 0) {
      this.logger.info(`Nenhuma factura por comunicar desde ${corte.toISODate()}.`)
    } else {
      this.logger.success(`${consideradas} factura(s) por comunicar; ${submetidas} submetida(s).`)
    }

    if (falhas.length > 0) {
      this.logger.error(`${falhas.length} factura(s) não puderam ser comunicadas:`)
      for (const falha of falhas) {
        this.logger.error(`  ${falha.factura_id} [${falha.estado}]: ${falha.motivo ?? '—'}`)
      }
      this.exitCode = 1
    }
  }

  /** Segunda metade: o veredicto do que já lá está. */
  private async consultar(service: MinfinService) {
    if (this.simular) {
      // `--simular` lê a mesma lista que a execução a sério consumiria, e não
      // uma aproximação dela — senão o ensaio não diz nada sobre o que vai
      // acontecer.
      const pendentes = await service.pendentesDeVeredicto(this.limite)

      if (pendentes.length === 0) {
        this.logger.info('Nenhuma submissão à espera de veredicto.')
        return
      }

      this.logger.info(`${pendentes.length} submissão(ões) seriam consultadas:`)
      for (const s of pendentes) {
        this.logger.info(
          `  ${s.id}  requestID=${s.request_id}  documentos=${s.numero_documentos}  tentativas=${s.tentativas_estado}`
        )
      }
      return
    }

    const { consultadas, concluidas, falhas } = await service.sincronizarPendentes(this.limite)

    if (consultadas === 0 && falhas.length === 0) {
      this.logger.info('Nenhuma submissão à espera de veredicto.')
      return
    }

    this.logger.success(
      `${consultadas} submissão(ões) consultada(s); ${concluidas} com veredicto final.`
    )

    /*
     * As falhas são listadas e o comando sai com erro — mas só DEPOIS de ter
     * tratado todas as outras. Um contribuinte sem credenciais configuradas
     * (ver `repositorios/credenciais.ts`) não pode impedir que as submissões
     * dos restantes sejam consultadas, e um cron que não distinga "correu tudo"
     * de "correu metade" não serve para vigiar nada.
     */
    if (falhas.length > 0) {
      this.logger.error(`${falhas.length} submissão(ões) não puderam ser consultadas:`)
      for (const falha of falhas) {
        this.logger.error(`  ${falha.submissao_id}: ${falha.motivo}`)
      }
      this.exitCode = 1
    }
  }
}
