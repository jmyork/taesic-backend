import { BaseSchema } from '@adonisjs/lucid/schema'

import { temTabela } from '../helpers/esquema.js'

export default class extends BaseSchema {
  protected tableName = 'vendapagamento'

  /**
   * Re-executável: cada passo pergunta antes de fazer. Ver
   * `database/helpers/esquema.ts` para o porquê de isto não ser opcional — o MySQL
   * não faz DDL transaccional, portanto uma migração que falhe a meio deixa o
   * esquema meio alterado E por registar, e a corrida seguinte bate na mesma
   * instrução para sempre.
   */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) {
        await db.schema.createTable(this.tableName, (table) => {
          table.uuid('id').notNullable()
          table.timestamp('created_at').notNullable().defaultTo(this.now())
          table.timestamp('updated_at').notNullable().defaultTo(this.now())
          table.timestamp('deleted_at').nullable()
          table.uuid('venda_id').nullable()
          table.uuid('metodo_pagamento_id').nullable()
          table.decimal('valor', 22, 2).notNullable()
          table.string('referencia', 255).nullable()
          // A caixa onde o dinheiro entrou; nulo = a caixa da própria venda (ver
          // `..._640_alter_vendapagamento_caixa`).
          table.uuid('caixa_id').nullable()
          table.primary(['id'])
          table.index(['deleted_at'], 'vendapagamento_deleted_at_index')
          table.index(['caixa_id'], 'vendapagamento_caixa_id_index')
          table
            .foreign(['caixa_id'], 'vendapagamento_caixa_id_foreign')
            .references(['id'])
            .inTable('caixa')
            .onDelete('SET NULL')
            .onUpdate('NO ACTION')
          table
            .foreign(['metodo_pagamento_id'], 'vendapagamento_metodo_pagamento_id_foreign')
            .references(['id'])
            .inTable('metodopagamento')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
          table
            .foreign(['venda_id'], 'vendapagamento_venda_id_foreign')
            .references(['id'])
            .inTable('vendas')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
        })
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (await temTabela(db, this.tableName)) {
        await db.schema.dropTable(this.tableName)
      }
    })
  }
}
