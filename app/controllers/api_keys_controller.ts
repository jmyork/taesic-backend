import type { HttpContext } from '@adonisjs/core/http'
import ApiKeyRepository from '#repositories/api_key_repository'
import { createApiKeyValidator } from '#validators/api_key_validator'
import { PERMISSAO_DO_ESCOPO, type EscopoDaApi } from '../helpers/api_keys.js'
import type User from '#models/user'
import { userHasPermission } from '../helpers/Utils.js'

export default class ApiKeysController {
  private repo = new ApiKeyRepository()

  /** Para o menu saber se mostra o portal. Fora do RBAC: perguntar não é uma violação. */
  async acesso({ auth }: HttpContext) {
    const pode = await userHasPermission(auth.user!, 'domain_api_keys.index')
    return { data: { pode }, status: 200 }
  }

  async index({ params }: HttpContext) {
    const data = await this.repo.listar(params.company_alias)
    return { data, message: 'Listagem realizada com sucesso', status: 200 }
  }

  async store({ params, request, response, auth }: HttpContext) {
    const payload = await request.validateUsing(createApiKeyValidator)
    const recusa = await this.semPermissaoPara(auth.user!, payload.escopos)
    if (recusa) return response.forbidden(recusa)

    const { chave, token } = await this.repo.criar(params.company_alias, {
      ...payload,
      criada_por: auth.user!.id,
    })
    // O campo chama-se `token` para o registo de actividade o redigir.
    return response.created({
      data: { ...chave.serialize(), token },
      message: 'Chave criada. Copie o token agora: não voltará a ser mostrado.',
      status: 201,
    })
  }

  async regenerar({ params, response, auth }: HttpContext) {
    const actual = await this.repo.activa(params.id, params.company_alias)
    // Regenerar entrega um token: exige os mesmos poderes que criar a chave.
    const recusa = await this.semPermissaoPara(auth.user!, actual.escopos as EscopoDaApi[])
    if (recusa) return response.forbidden(recusa)

    const { chave, token } = await this.repo.regenerar(params.id, params.company_alias)
    return {
      data: { ...chave.serialize(), token },
      message: 'Token regenerado. O anterior deixou de funcionar.',
      status: 200,
    }
  }

  private async semPermissaoPara(user: User, escopos: EscopoDaApi[]) {
    for (const escopo of escopos) {
      if (!(await userHasPermission(user, PERMISSAO_DO_ESCOPO[escopo]))) {
        return {
          data: null,
          message: `O seu papel não permite uma chave com "${escopo}".`,
          status: 403,
        }
      }
    }
    return null
  }

  async destroy({ params }: HttpContext) {
    await this.repo.revogar(params.id, params.company_alias)
    return { data: null, message: 'Chave revogada', status: 200 }
  }
}
