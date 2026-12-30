import type { HttpContext } from '@adonisjs/core/http'
import type EncomendaOnline from '#models/encomenda_online'
import EncomendaRepository from '#repositories/encomenda_repository'
import NifService from '#services/nif_service'
import {
  chaveDaEncomendaValidator,
  comprovativoValidator,
  createEncomendaValidator,
  recepcaoValidator,
  reenviarLinkValidator,
} from '#validators/encomenda_validator'
import { chaveDoCliente, iguais } from '../helpers/encomendas.js'
import { avisarComprador } from '../helpers/encomenda_avisos.js'
import { facturaDaEncomenda } from '../helpers/encomenda_factura.js'

/** O que o comprador vê na loja. O código de recepção só segue por email. */
const paraOCliente = (e: EncomendaOnline) => ({
  referencia: e.referencia,
  estado: e.estado,
  criada_em: e.createdAt.toISO(),
  cliente_nome: e.cliente_nome,
  linhas: e.linhas,
  subtotal: e.subtotal,
  taxa: e.taxa,
  total: e.total,
  lat: e.lat,
  lng: e.lng,
  morada: e.morada,
  comprovativo: e.comprovativo,
  entregue_em: e.entregue_em?.toISO() ?? null,
})

/** Encomendas na API pública, chamada pela loja online da empresa. */
export default class ApiEncomendasController {
  private repo = new EncomendaRepository()
  private nifs = new NifService()

  /** Para a loja avisar o comprador antes de ele pedir e pagar. */
  async nif({ params }: HttpContext) {
    const r = await this.nifs.consultar(String(params.nif))
    return {
      data: { disponivel: r.disponivel, valido: r.found, nome: r.data?.nome ?? null },
      status: 200,
    }
  }

  async criar({ request, response, apiChave }: HttpContext) {
    const dados = await createEncomendaValidator.validate(request.body())
    const linhas = dados.linhas.map((l) => ({
      ...l,
      opcoes: l.opcoes ?? '',
      design: l.design ?? '',
    }))
    // O que não é só digital tem de ser entregue nalgum sítio.
    if (linhas.some((l) => l.natureza !== 'digital') && (dados.lat === undefined || dados.lng === undefined)) {
      return response.unprocessableEntity({
        data: null,
        message: 'Indique no mapa o local de entrega.',
        status: 422,
      })
    }
    // O NIF confirma-se aqui, antes de haver o que pagar: é nele que sai a factura.
    let nifNome: string | undefined
    if (dados.cliente_nif) {
      const r = await this.nifs.consultar(dados.cliente_nif)
      if (!r.disponivel) {
        return response.serviceUnavailable({
          data: null,
          message: 'Não foi possível verificar o NIF agora. Tente daqui a pouco ou deixe o campo vazio.',
          status: 503,
        })
      }
      if (!r.found) {
        return response.unprocessableEntity({
          data: null,
          message:
            'O NIF indicado não é válido, por isso não podemos emitir a factura nesse NIF. Corrija-o ou deixe o campo vazio.',
          status: 422,
        })
      }
      dados.cliente_nif = r.nif
      nifNome = r.data?.nome ?? undefined
    }
    const e = await this.repo.criar(apiChave!.empresaId, { ...dados, linhas, nif_nome: nifNome })
    // A chave do link não volta para a loja: chega ao comprador pelo email.
    return response.created({
      data: { referencia: e.referencia, email_enviado: await avisarComprador(e) },
      message: 'Encomenda registada',
      status: 201,
    })
  }

  async ver(ctx: HttpContext) {
    const { chave } = await chaveDaEncomendaValidator.validate(ctx.request.qs())
    const e = await this.doCliente(ctx, chave)
    if (!e) return this.naoEncontrada(ctx)
    return { data: { ...paraOCliente(e), factura: await facturaDaEncomenda(e) }, status: 200 }
  }

  /** O clique no email: a encomenda passa a contar. */
  async confirmar(ctx: HttpContext) {
    const { chave } = await chaveDaEncomendaValidator.validate(ctx.request.body())
    const e = await this.doCliente(ctx, chave)
    if (!e) return this.naoEncontrada(ctx)
    const mudou = await this.repo.confirmar(e)
    if (mudou) await avisarComprador(e)
    return this.responder(ctx, e, mudou, 'Encomenda confirmada.')
  }

  /**
   * Volta a enviar o email do passo actual. Responde sempre o mesmo, para não revelar
   * que referências ou endereços existem.
   */
  async reenviar(ctx: HttpContext) {
    const { referencia, email } = await reenviarLinkValidator.validate(ctx.request.body())
    const e = await this.repo.procurar(ctx.apiChave!.empresaId, referencia)
    if (e?.cliente_email && e.cliente_email.toLowerCase() === email.toLowerCase()) {
      await avisarComprador(e)
    }
    return { data: null, message: 'Se os dados conferirem, o email foi enviado.', status: 200 }
  }

  async comprovativo(ctx: HttpContext) {
    const { chave, comprovativo } = await comprovativoValidator.validate(ctx.request.body())
    const e = await this.doCliente(ctx, chave)
    if (!e) return this.naoEncontrada(ctx)
    const mudou = await this.repo.passar(e, ['aguarda_pagamento'], { comprovativo })
    return this.responder(ctx, e, mudou, 'Recebemos a referência do pagamento.')
  }

  /** O comprador diz se recebeu (com o código do email) ou não. */
  async recepcao(ctx: HttpContext) {
    const { chave, recebeu, codigo, motivo } = await recepcaoValidator.validate(ctx.request.body())
    const e = await this.doCliente(ctx, chave)
    if (!e) return this.naoEncontrada(ctx)

    if (!recebeu) {
      // Também contesta uma entrega que a equipa deu como feita.
      const mudou = await this.repo.passar(e, ['por_entregar', 'entregue'], {
        estado: 'reclamada',
        reclamacao: motivo || 'O cliente indica que não recebeu.',
      })
      return this.responder(ctx, e, mudou, 'A loja foi informada.')
    }

    const resultado = await this.repo.confirmarEntrega(e, codigo!, 'cliente')
    if (resultado === 'errado' || resultado === 'bloqueada') {
      return ctx.response.unprocessableEntity({
        data: null,
        message:
          resultado === 'errado'
            ? 'O código não está certo.'
            : 'Demasiados códigos errados. Contacte a loja para desbloquear.',
        status: 422,
      })
    }
    return this.responder(ctx, e, resultado === 'ok', 'Recepção confirmada.')
  }

  private async doCliente({ params, apiChave }: HttpContext, chave: string) {
    const e = await this.repo.procurar(apiChave!.empresaId, params.referencia)
    return e && iguais(chave, chaveDoCliente(e.id)) ? e : null
  }

  private naoEncontrada({ response }: HttpContext) {
    return response.notFound({ data: null, message: 'Encomenda não encontrada', status: 404 })
  }

  private responder({ response }: HttpContext, e: EncomendaOnline, mudou: boolean, mensagem: string) {
    if (!mudou) {
      return response.conflict({
        data: null,
        message: 'Esse passo já não é possível nesta encomenda.',
        status: 409,
      })
    }
    return response.ok({ data: paraOCliente(e), message: mensagem, status: 200 })
  }
}
