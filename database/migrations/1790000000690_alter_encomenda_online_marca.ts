import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna } from '../helpers/esquema.js'

/** A marca da loja onde a encomenda foi feita: é com ela que os emails saem. */
export default class extends BaseSchema {
  protected tableName = 'encomenda_online'

  async up() {
    this.defer(async (db) => {
      if (!(await temColuna(db, this.tableName, 'loja_nome'))) {
        await db.schema.alterTable(this.tableName, (table) => {
          table.string('loja_nome', 40).nullable()
          table.string('loja_destaque', 20).nullable()
          table.string('loja_cor', 7).nullable()
        })
      }
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('loja_nome')
      table.dropColumn('loja_destaque')
      table.dropColumn('loja_cor')
    })
  }
}
