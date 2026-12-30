import mail from '@adonisjs/mail/services/main'
import logger from '@adonisjs/core/services/logger'
import Empresa from '#models/empresa'
import type EncomendaOnline from '#models/encomenda_online'
import EncomendaMail from '#mails/encomenda_mail'
import { chaveDoCliente, codigoDeEntrega } from './encomendas.js'
import { facturaDaEncomenda } from './encomenda_factura.js'

const kz = (n: number) => `${n.toLocaleString('de-DE')} Kz`

/** O que dizer ao comprador consoante o ponto em que a encomenda está. */
function mensagem(e: EncomendaOnline) {
  switch (e.estado) {
    case 'por_confirmar':
      return {
        assunto: 'Confirme a sua encomenda',
        linhas: [
          'Recebemos o seu pedido. Para o confirmar, abra o link abaixo.',
          e.total === null ? 'O total será indicado pela loja.' : `Total: ${kz(e.total)}.`,
        ],
        botao: 'Confirmar encomenda',
      }
    case 'a_orcamentar':
      return {
        assunto: 'Encomenda confirmada',
        linhas: ['A loja vai indicar o total e avisamos quando puder pagar.'],
        botao: 'Acompanhar encomenda',
      }
    case 'aguarda_pagamento':
      return {
        assunto: 'Encomenda por pagar',
        linhas: [`Total a pagar: ${kz(e.total!)}.`, 'A entrega é feita depois de confirmado o pagamento.'],
        botao: 'Ver como pagar',
      }
    case 'por_entregar':
    case 'reclamada':
      return {
        assunto: e.factura_id ? 'A sua factura e o código de recepção' : 'O seu código de recepção',
        linhas: [
          'O pagamento está confirmado.',
          'Depois de receber a encomenda, introduza este código na página de acompanhamento ou dê-o a quem a entregar. Antes disso, não.',
        ],
        codigo: codigoDeEntrega(e.id),
        botao: 'Confirmar a recepção',
      }
    default:
      return { assunto: 'A sua encomenda', linhas: ['Veja o estado actual.'], botao: 'Ver encomenda' }
  }
}

/** Devolve `false` se o email não saiu: a encomenda fica, e pode reenviar-se. */
export async function avisarComprador(e: EncomendaOnline): Promise<boolean> {
  if (!e.cliente_email || !e.loja_url) return false
  try {
    const empresa = await Empresa.findOrFail(e.empresa_id)
    await mail.send(
      new EncomendaMail({
        ...mensagem(e),
        // Sem marca da loja, fala a empresa que vende.
        marca: {
          nome: e.loja_nome ?? empresa.nome,
          destaque: e.loja_destaque ?? '',
          cor: e.loja_cor ?? '#3a3b41',
        },
        factura: e.estado === 'por_entregar' ? await facturaDaEncomenda(e) : null,
        itens: e.linhas,
        taxa: e.taxa,
        destinatario: e.cliente_email,
        nome: e.cliente_nome,
        empresa: empresa.nome,
        referencia: e.referencia,
        url: `${e.loja_url}/pedido/${e.referencia}?c=${chaveDoCliente(e.id)}`,
      })
    )
    return true
  } catch (erro) {
    logger.error({ erro: (erro as Error).message, referencia: e.referencia }, 'aviso de encomenda não enviado')
    return false
  }
}
