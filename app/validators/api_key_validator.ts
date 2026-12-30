import vine from '@vinejs/vine'
import { ESCOPOS_DA_API } from '../helpers/api_keys.js'

export const createApiKeyValidator = vine.compile(
  vine.object({
    // Sem `.escape()`: nomes com apóstrofo têm de ficar como foram escritos.
    nome: vine.string().trim().minLength(2).maxLength(100),
    escopos: vine.array(vine.enum(ESCOPOS_DA_API)).minLength(1),
  })
)

export const apiCatalogoValidator = vine.compile(
  vine.object({
    page: vine.number().min(1).withoutDecimals().optional(),
    limit: vine.number().min(1).max(100).withoutDecimals().optional(),
    q: vine.string().trim().maxLength(255).optional(),
    categoria_id: vine.string().uuid().optional(),
  })
)

export const apiPublicaListaValidator = vine.compile(
  vine.object({
    page: vine.number().min(1).withoutDecimals().optional(),
    limit: vine.number().min(1).max(100).withoutDecimals().optional(),
    nome: vine.string().trim().maxLength(255).optional(),
  })
)
