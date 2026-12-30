import db from '@adonisjs/lucid/services/db'
import ApiKey from '#models/api_key'
import Empresa from '#models/empresa'
import LimiteDeChavesException from '#exceptions/limite_de_chaves_exception'
import { gerarToken } from '../helpers/api_keys.js'
import { bloquearEmpresaParaSequencial } from '../helpers/sequencial_numero.js'

const MAXIMO_DE_CHAVES_ACTIVAS = 10

export default class ApiKeyRepository {
  async listar(companyAlias: string) {
    const empresa = await Empresa.findByOrFail('company_alias', companyAlias)
    return ApiKey.query().where('empresa_id', empresa.id).orderBy('created_at', 'desc')
  }

  async criar(companyAlias: string, data: { nome: string; escopos: string[]; criada_por: string }) {
    const empresa = await Empresa.findByOrFail('company_alias', companyAlias)
    const { token, hash, prefixo } = gerarToken()

    const chave = await db.transaction(async (trx) => {
      // O bloqueio da empresa impede que dois pedidos em paralelo passem ambos o limite.
      await bloquearEmpresaParaSequencial(trx, empresa.id)
      const activas = await ApiKey.query({ client: trx })
        .where('empresa_id', empresa.id)
        .whereNull('revogada_em')
      if (activas.length >= MAXIMO_DE_CHAVES_ACTIVAS) throw new LimiteDeChavesException()

      return ApiKey.create(
        { ...data, escopos: [...new Set(data.escopos)], empresa_id: empresa.id, hash, prefixo },
        { client: trx }
      )
    })

    return { chave, token }
  }

  /** A chave activa, para quem chama confirmar as permissões antes de a regenerar. */
  async activa(id: string, companyAlias: string) {
    const empresa = await Empresa.findByOrFail('company_alias', companyAlias)
    return ApiKey.query()
      .where('id', id)
      .where('empresa_id', empresa.id)
      .whereNull('revogada_em')
      .firstOrFail()
  }

  /** Token novo na mesma chave: o anterior deixa de funcionar nesse instante. */
  async regenerar(id: string, companyAlias: string) {
    const chave = await this.activa(id, companyAlias)
    const { token, hash, prefixo } = gerarToken()
    chave.merge({ hash, prefixo, ultimo_uso_em: null })
    await chave.save()
    return { chave, token }
  }

  async revogar(id: string, companyAlias: string) {
    const empresa = await Empresa.findByOrFail('company_alias', companyAlias)
    const chave = await ApiKey.query().where('id', id).where('empresa_id', empresa.id).firstOrFail()
    if (!chave.revogada_em) {
      await ApiKey.query().where('id', chave.id).update({ revogada_em: new Date() })
    }
  }
}
