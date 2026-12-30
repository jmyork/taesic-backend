import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

export type LinhaDaEncomenda = {
  nome: string
  numero: number
  quantidade: number
  opcoes: string
  design: string
  valor: number | null
  natureza: 'fisico' | 'servico' | 'digital'
}

const numero = { consume: (v: string | null) => (v === null ? null : Number(v)) }

/** Encomenda feita numa loja online através da API pública. */
export default class EncomendaOnline extends BaseModel {
  static table = 'encomenda_online'

  @column({ isPrimary: true })
  declare id: string

  @column()
  declare empresa_id: string

  @column()
  declare referencia: string

  @column()
  declare estado: string

  @column()
  declare cliente_nome: string

  @column()
  declare cliente_telefone: string

  @column()
  declare cliente_nif: string | null

  @column()
  declare cliente_email: string | null

  /** O nome que o NIF tem no registo; é em nome dele que sai a factura. */
  @column()
  declare nif_nome: string | null

  @column()
  declare factura_id: string | null

  /** Endereço da loja onde o comprador acompanha a encomenda. */
  @column()
  declare loja_url: string | null

  /** A marca da loja, para os emails: `loja_destaque` é a parte do nome a negrito. */
  @column()
  declare loja_nome: string | null

  @column()
  declare loja_destaque: string | null

  @column()
  declare loja_cor: string | null

  @column.dateTime()
  declare confirmada_em: DateTime | null

  @column()
  declare cliente_id: string | null

  @column()
  declare notas: string | null

  @column({
    prepare: (valor: LinhaDaEncomenda[]) => JSON.stringify(valor ?? []),
    consume: (valor: string) => JSON.parse(valor || '[]'),
  })
  declare linhas: LinhaDaEncomenda[]

  @column(numero)
  declare subtotal: number

  @column(numero)
  declare taxa: number

  @column(numero)
  declare total: number | null

  @column(numero)
  declare lat: number | null

  @column(numero)
  declare lng: number | null

  @column()
  declare morada: string | null

  @column()
  declare comprovativo: string | null

  /** Códigos de entrega errados seguidos. */
  @column()
  declare tentativas: number

  @column.dateTime()
  declare pago_em: DateTime | null

  @column()
  declare pago_confirmado_por: string | null

  @column.dateTime()
  declare entregue_em: DateTime | null

  /** `cliente` (na loja) ou `loja` (a equipa, com o código). */
  @column()
  declare entregue_por: string | null

  @column()
  declare reclamacao: string | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static uuid(model: EncomendaOnline) {
    model.id ??= randomUUID()
  }
}
