import { BaseSchema } from '@adonisjs/lucid/schema'

import { temTabela } from '../helpers/esquema.js'

export default class extends BaseSchema {
  protected tableName = 'api_key'

  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) {
        await db.schema.createTable(this.tableName, (table) => {
          table.uuid('id').primary()
          table.uuid('empresa_id').notNullable()
          table.string('nome', 100).notNullable()
          table.string('prefixo', 16).notNullable()
          table.string('hash', 64).notNullable().unique()
          table.text('escopos').notNullable()
          table.uuid('criada_por').nullable()
          table.timestamp('ultimo_uso_em').nullable()
          table.timestamp('revogada_em').nullable()
          table.timestamp('created_at').nullable()
          table.timestamp('updated_at').nullable()
          table.index(['empresa_id'])
          table.foreign('empresa_id').references('id').inTable('empresa').onDelete('CASCADE')
        })
      }
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
