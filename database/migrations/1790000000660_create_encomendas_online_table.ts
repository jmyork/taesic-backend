import { BaseSchema } from '@adonisjs/lucid/schema'

import { temTabela } from '../helpers/esquema.js'

export default class extends BaseSchema {
  protected tableName = 'encomenda_online'

  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) {
        await db.schema.createTable(this.tableName, (table) => {
          table.uuid('id').primary()
          table.uuid('empresa_id').notNullable()
          table.string('referencia', 20).notNullable()
          table.string('estado', 24).notNullable().defaultTo('aguarda_pagamento')
          table.string('cliente_nome', 120).notNullable()
          table.string('cliente_telefone', 20).notNullable()
          table.string('cliente_nif', 30).nullable()
          table.uuid('cliente_id').nullable()
          table.string('notas', 500).nullable()
          table.text('linhas').notNullable()
          table.decimal('subtotal', 14, 2).notNullable().defaultTo(0)
          table.decimal('taxa', 14, 2).notNullable().defaultTo(0)
          table.decimal('total', 14, 2).nullable()
          table.decimal('lat', 10, 7).nullable()
          table.decimal('lng', 10, 7).nullable()
          table.string('morada', 300).nullable()
          table.string('comprovativo', 80).nullable()
          table.integer('tentativas').notNullable().defaultTo(0)
          table.timestamp('pago_em').nullable()
          table.uuid('pago_confirmado_por').nullable()
          table.timestamp('entregue_em').nullable()
          table.string('entregue_por', 10).nullable()
          table.string('reclamacao', 400).nullable()
          table.timestamp('created_at').nullable()
          table.timestamp('updated_at').nullable()
          table.unique(['empresa_id', 'referencia'])
          table.index(['empresa_id', 'estado'])
          table.foreign('empresa_id').references('id').inTable('empresa').onDelete('CASCADE')
        })
      }
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
