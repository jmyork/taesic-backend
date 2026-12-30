import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna } from '../helpers/esquema.js'

/** O acompanhamento passa a ser feito pelo link enviado ao email do comprador. */
export default class extends BaseSchema {
  protected tableName = 'encomenda_online'

  async up() {
    this.defer(async (db) => {
      if (!(await temColuna(db, this.tableName, 'cliente_email'))) {
        await db.schema.alterTable(this.tableName, (table) => {
          table.string('cliente_email', 254).nullable()
          table.string('loja_url', 200).nullable()
          table.timestamp('confirmada_em').nullable()
        })
      }
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('cliente_email')
      table.dropColumn('loja_url')
      table.dropColumn('confirmada_em')
    })
  }
}
