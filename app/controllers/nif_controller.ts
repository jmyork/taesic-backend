import type { HttpContext } from '@adonisjs/core/http'
import NifService from '#services/nif_service'

/**
 * Proxy autenticado para o serviço de consulta de NIF (`bknkv-utils-api-resources`).
 *
 * O frontend nunca deve falar directamente com esse serviço: ele não tem
 * autenticação, é um scraper lento (4-14s) e está normalmente noutra porta/host.
 * Aqui ganha-se autenticação, isolamento por empresa, timeout curto e cache.
 *
 * Há DUAS acções, e a diferença entre elas é de segurança, não de conveniência:
 *
 * - `consultar` — nome, tipo, estado e regime de IVA. Serve também a rota PÚBLICA
 *   (`api/nif/:nif`, usada no registo de empresa, onde ainda não há conta).
 * - `consultarDetalhado` — o mesmo, e para um particular acrescenta o que o bilhete de
 *   identidade diz dele (data de nascimento, filiação, naturalidade…). Só está ligada à rota
 *   de domínio, atrás de autenticação e de `domain_nif.consultar`. Ligá-la à rota pública
 *   seria deixar qualquer pessoa obter a filiação de um cidadão a partir de um número.
 */
export default class NifController {
  private service = new NifService()

  async consultar({ params, request }: HttpContext) {
    const data = await this.service.consultar(params.nif, { force: this.forcar(request) })

    return { data, message: data.message, status: 200 }
  }

  async consultarDetalhado({ params, request }: HttpContext) {
    const data = await this.service.consultarComDetalhe(params.nif, { force: this.forcar(request) })

    return { data, message: data.message, status: 200 }
  }

  /** `force=true` ignora a cache e volta a consultar o portal — para quando o utilizador sabe
   * que os dados mudaram (ex.: regime de IVA acabou de ser alterado). */
  private forcar(request: HttpContext['request']) {
    return request.input('force') === 'true' || request.input('force') === true
  }
}
