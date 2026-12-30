import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { BaseModel, beforeCreate, column } from '@adonisjs/lucid/orm'

/** Chave com que o sistema de um cliente chama a API pública (`/api/v1`). */
export default class ApiKey extends BaseModel {
  static table = 'api_key'

  @column({ isPrimary: true })
  declare id: string

  @column()
  declare empresa_id: string

  @column()
  declare nome: string

  /** Os primeiros caracteres do token, para a pessoa reconhecer a chave numa lista. */
  @column()
  declare prefixo: string

  /** SHA-256 do token. O token em si não é guardado em lado nenhum. */
  @column({ serializeAs: null })
  declare hash: string

  @column({
    prepare: (valor: string[]) => JSON.stringify(valor ?? []),
    consume: (valor: string) => JSON.parse(valor || '[]'),
  })
  declare escopos: string[]

  @column()
  declare criada_por: string | null

  @column.dateTime()
  declare ultimo_uso_em: DateTime | null

  @column.dateTime()
  declare revogada_em: DateTime | null

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @beforeCreate()
  static uuid(model: ApiKey) {
    model.id ??= randomUUID()
  }
}
