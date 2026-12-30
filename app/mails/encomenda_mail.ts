import { BaseMail } from '@adonisjs/mail'
import { remetenteDasLojas } from '#mails/remetente'
import type { LinhaDaEncomenda } from '#models/encomenda_online'
import type { facturaDaEncomenda } from '../helpers/encomenda_factura.js'

export type AvisoDeEncomenda = {
  destinatario: string
  nome: string
  empresa: string
  referencia: string
  assunto: string
  linhas: string[]
  codigo?: string
  url: string
  botao: string
  factura: Awaited<ReturnType<typeof facturaDaEncomenda>>
  itens: LinhaDaEncomenda[]
  taxa: number
  marca: { nome: string; destaque: string; cor: string }
}

/** Uma só mensagem para todos os passos de uma encomenda online. */
export default class EncomendaMail extends BaseMail {
  constructor(private readonly aviso: AvisoDeEncomenda) {
    super()
  }

  prepare() {
    const { destinatario, assunto, marca } = this.aviso
    const loja = `${marca.nome}${marca.destaque}`
    this.message
      .to(destinatario)
      .from(remetenteDasLojas(), loja)
      .subject(`${assunto} — ${loja}`)
      .htmlView('emails/encomenda', {
        ...this.aviso,
        codigo: this.aviso.codigo ?? '',
        year: new Date().getFullYear(),
      })
  }
}
