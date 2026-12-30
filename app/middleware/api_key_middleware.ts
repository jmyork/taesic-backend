import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import db from '@adonisjs/lucid/services/db'
import ApiKey from '#models/api_key'
import { hashDoToken, PREFIXO_DO_TOKEN, type EscopoDaApi } from '../helpers/api_keys.js'
import { logSecurityEvent } from '../helpers/security_logger.js'

declare module '@adonisjs/core/http' {
  interface HttpContext {
    apiChave?: {
      id: string
      nome: string
      escopos: string[]
      criadaPor: string | null
      empresaId: string
      empresaNome: string
      companyAlias: string
    }
  }
}

/** Autentica a API pública pela chave em `Authorization: Bearer tsk_...`. */
export default class ApiKeyMiddleware {
  async handle(ctx: HttpContext, next: NextFn, opcoes: { escopo?: EscopoDaApi } = {}) {
    const token = ctx.request.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]

    const linha = token?.startsWith(PREFIXO_DO_TOKEN)
      ? await db
          .from('api_key')
          .join('empresa', 'empresa.id', 'api_key.empresa_id')
          .where('api_key.hash', hashDoToken(token))
          .whereNull('api_key.revogada_em')
          .whereNull('empresa.deleted_at')
          .select(
            'api_key.id',
            'empresa.id as empresa_id',
            'empresa.nome as empresa_nome',
            'empresa.company_alias',
            'empresa.suspensa_em'
          )
          .first()
      : null

    if (!linha) {
      logSecurityEvent('api_key_invalida', { rota: ctx.route?.pattern }, ctx)
      return ctx.response.unauthorized({
        data: null,
        message: 'Chave de API em falta, inválida ou revogada.',
        status: 401,
        code: 'API_KEY_INVALIDA',
      })
    }

    if (linha.suspensa_em) {
      return ctx.response.forbidden({
        data: null,
        message: 'Esta empresa está suspensa. Contacte o suporte da plataforma.',
        status: 403,
        code: 'EMPRESA_SUSPENSA',
      })
    }

    const chave = await ApiKey.findOrFail(linha.id)
    ctx.apiChave = {
      id: chave.id,
      nome: chave.nome,
      escopos: chave.escopos,
      criadaPor: chave.criada_por,
      empresaId: linha.empresa_id,
      empresaNome: linha.empresa_nome,
      companyAlias: linha.company_alias,
    }

    if (opcoes.escopo && !chave.escopos.includes(opcoes.escopo)) {
      return ctx.response.forbidden({
        data: null,
        message: `Esta chave não tem a permissão "${opcoes.escopo}".`,
        status: 403,
        code: 'API_KEY_SEM_PERMISSAO',
      })
    }

    // No máximo uma escrita por minuto, para não gravar em cada pedido.
    if (!chave.ultimo_uso_em || Date.now() - chave.ultimo_uso_em.toMillis() > 60_000) {
      await ApiKey.query().where('id', chave.id).update({ ultimo_uso_em: new Date() })
    }

    return next()
  }
}
