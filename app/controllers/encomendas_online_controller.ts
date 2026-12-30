import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Empresa from '#models/empresa'
import type EncomendaOnline from '#models/encomenda_online'
import EncomendaRepository from '#repositories/encomenda_repository'
import {
  codigoDeEntregaValidator,
  listaDeEncomendasValidator,
  precoDaEncomendaValidator,
} from '#validators/encomenda_validator'
import { MAXIMO_DE_TENTATIVAS } from '../helpers/encomendas.js'
import { userHasPermission } from '../helpers/Utils.js'
import { avisarComprador } from '../helpers/encomenda_avisos.js'
import db from '@adonisjs/lucid/services/db'
import FacturaRepository from '#repositories/factura_repository'

/** O que a equipa vê. O código de entrega nunca sai daqui: só o cliente o conhece. */
const paraAEquipa = (e: EncomendaOnline) => ({
  ...e.serialize(),
  bloqueada: e.tentativas >= MAXIMO_DE_TENTATIVAS,
})

const agora = () => DateTime.now().toSQL({ includeOffset: false })

export default class EncomendasOnlineController {
  private repo = new EncomendaRepository()

  private async empresaId(params: Record<string, string>) {
    return (await Empresa.findByOrFail('company_alias', params.company_alias)).id
  }

  private async carregar(params: Record<string, string>) {
    return this.repo.obter(await this.empresaId(params), params.id)
  }

  /** Para o menu saber se mostra a página. Fora do RBAC: perguntar não é uma violação. */
  async acesso({ auth }: HttpContext) {
    const pode = await userHasPermission(auth.user!, 'domain_encomendas_online.index')
    return { data: { pode }, status: 200 }
  }

  async index({ params, request }: HttpContext) {
    const filtros = await listaDeEncomendasValidator.validate(request.qs())
    const empresaId = await this.empresaId(params)
    const lista = await this.repo.listar(empresaId, filtros)
    return {
      data: {
        encomendas: lista.all().map(paraAEquipa),
        total: lista.total,
        paginas: lista.lastPage,
        por_estado: await this.repo.contar(empresaId),
      },
      message: 'Listagem realizada com sucesso',
      status: 200,
    }
  }

  async show({ params }: HttpContext) {
    return { data: paraAEquipa(await this.carregar(params)), status: 200 }
  }

  async preco(ctx: HttpContext) {
    const { total } = await ctx.request.validateUsing(precoDaEncomendaValidator)
    const e = await this.carregar(ctx.params)
    const mudou = await this.repo.passar(e, ['a_orcamentar'], {
      estado: 'aguarda_pagamento',
      total,
    })
    const enviado = mudou && (await avisarComprador(e))
    return this.responder(ctx, e, mudou, `Preço definido. ${enviado ? 'O comprador foi avisado por email.' : 'Atenção: o email não saiu; reenvie.'}`)
  }

  async pagamento(ctx: HttpContext) {
    const e = await this.carregar(ctx.params)
    // Pagamento e factura andam juntos: se o documento não sair, o pagamento não fica dado.
    const mudou = await db.transaction(async (trx) => {
      const passou = await this.repo.passar(
        e,
        ['aguarda_pagamento'],
        { estado: 'por_entregar', pago_em: agora(), pago_confirmado_por: ctx.auth.user!.id },
        trx
      )
      if (!passou) return false
      // Pago antes de entregue: factura de adiantamento, sem venda nem saída de stock.
      const factura = await new FacturaRepository().emitir(
        {
          company_alias: ctx.params.company_alias,
          tipo: 'Factura de Adiantamento',
          total: e.total!,
          cliente_nome: e.nif_nome ?? e.cliente_nome,
          cliente_nif: e.cliente_nif ?? undefined,
          cliente_morada: e.morada ?? undefined,
          observacoes: `Encomenda online ${e.referencia}`,
          emitido_por_user_id: ctx.auth.user!.id,
        },
        trx
      )
      await trx.from('encomenda_online').where('id', e.id).update({ factura_id: factura.id })
      return true
    })
    if (mudou) await e.refresh()
    const enviado = mudou && (await avisarComprador(e))
    return this.responder(ctx, e, mudou, `Pagamento confirmado. ${enviado ? 'A factura e o código de recepção seguiram por email.' : 'Atenção: o email com o código não saiu; reenvie.'}`)
  }

  /** Volta a enviar ao comprador o email do passo actual. */
  async reenviar(ctx: HttpContext) {
    const e = await this.carregar(ctx.params)
    if (!(await avisarComprador(e))) {
      return ctx.response.unprocessableEntity({
        data: null,
        message: e.cliente_email ? 'O email não saiu. Tente mais tarde.' : 'Esta encomenda não tem email.',
        status: 422,
      })
    }
    return this.responder(ctx, e, true, 'Email reenviado.')
  }

  async cancelar(ctx: HttpContext) {
    const e = await this.carregar(ctx.params)
    const mudou = await this.repo.passar(e, ['por_confirmar', 'a_orcamentar', 'aguarda_pagamento'], {
      estado: 'cancelada',
    })
    return this.responder(ctx, e, mudou, 'Encomenda cancelada.')
  }

  /** Quem entrega indica o código da compra e o código que o cliente lhe der. */
  async entrega(ctx: HttpContext) {
    const { codigo, referencia } = await ctx.request.validateUsing(codigoDeEntregaValidator)
    const e = await this.repo.procurar(await this.empresaId(ctx.params), referencia)
    if (!e) {
      return ctx.response.notFound({
        data: null,
        message: 'Não há nenhuma encomenda com esse código de compra.',
        status: 404,
      })
    }

    const resultado = await this.repo.confirmarEntrega(e, codigo)
    const recusas = {
      errado: 'O código de entrega não está certo.',
      bloqueada: 'Demasiados códigos errados. Desbloqueie a encomenda para voltar a tentar.',
      estado: 'Esta encomenda não está por entregar.',
    }
    if (resultado !== 'ok') {
      return ctx.response.unprocessableEntity({
        data: null,
        message: recusas[resultado],
        status: 422,
      })
    }
    return this.responder(ctx, e, true, 'Entrega confirmada.')
  }

  async desbloquear(ctx: HttpContext) {
    const e = await this.carregar(ctx.params)
    e.tentativas = 0
    await e.save()
    return this.responder(ctx, e, true, 'Pode voltar a introduzir o código.')
  }

  private responder(ctx: HttpContext, e: EncomendaOnline, mudou: boolean, mensagem: string) {
    if (!mudou) {
      return ctx.response.conflict({
        data: null,
        message: 'O estado da encomenda já mudou. Actualize a página.',
        status: 409,
      })
    }
    return ctx.response.ok({ data: paraAEquipa(e), message: mensagem, status: 200 })
  }
}
