import MetodoPagamento from './metodopagamento.js'
import Vendas from './faturacao/vendas.js'
import { DateTime } from 'luxon'
import { BaseModel, column, beforeCreate, belongsTo } from '@adonisjs/lucid/orm'
import { randomUUID } from 'node:crypto'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

export default class vendapagamento extends BaseModel{

 static table='vendapagamento'

 @column({isPrimary:true})
 declare id:string

 @column.dateTime({autoCreate:true})
 declare createdAt:DateTime

 @column.dateTime({autoCreate:true,autoUpdate:true})
 declare updatedAt:DateTime

 @column.dateTime()
 declare deletedAt:DateTime|null

 @beforeCreate()
 static uuid(model:vendapagamento){
  model.id ??= randomUUID()
 }

  @column()
  declare venda_id: string
  @belongsTo(() => Vendas, {
          foreignKey: 'venda_id'
        })
  declare venda: BelongsTo<typeof Vendas>
  @column()
  declare metodo_pagamento_id: string
  @belongsTo(() => MetodoPagamento, {
          foreignKey: 'metodo_pagamento_id'
        })
  declare metodo_pagamento: BelongsTo<typeof MetodoPagamento>
  @column()
  declare valor: number

  /** Referência do comprovativo (nº de operação da transferência, recibo do TPA…).
   * Nullable: um pagamento em numerário não tem nem precisa de referência. */
  @column()
  declare referencia: string | null

  /**
   * A caixa onde o dinheiro entrou. **Nulo = a caixa da própria venda** (`vendas.caixa_id`),
   * que é o caso de todo o pagamento feito no acto da venda. Só preenchido por
   * `FacturaRepository.confirmarRecebimento()`, quando uma venda a prazo é recebida e o
   * dinheiro entra na caixa de quem o recebe — não na da venda, que já fechou.
   *
   * Quem agrega por caixa usa `SQL_CAIXA_DO_PAGAMENTO` (helpers/dinheiro_recebido.ts), nunca
   * esta coluna nem `vendas.caixa_id` sozinhas. Nenhum validator a aceita do pedido.
   */
  @column()
  declare caixa_id: string | null
}