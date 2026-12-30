import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna } from '../helpers/esquema.js'

/** A factura emitida no pagamento, e o nome que o NIF tem no registo das Finanças. */
export default class extends BaseSchema {
  protected tableName = 'encomenda_online'

  async up() {
    this.defer(async (db) => {
      if (!(await temColuna(db, this.tableName, 'factura_id'))) {
        await db.schema.alterTable(this.tableName, (table) => {
          table.string('nif_nome', 255).nullable()
          table.string('factura_id', 36).nullable()
        })
      }
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('nif_nome')
      table.dropColumn('factura_id')
    })
  }
}
