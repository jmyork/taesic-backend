import { DateTime } from 'luxon'
import Empresa from '#models/empresa'
import { RecuperarAliasDTO, UpdateempresaDTO } from '#dtos/empresa_dto'
import mail from '@adonisjs/mail/services/main'
import RecuperarAliasMail from '#mails/recuperar_alias_mail'
import { CreateEmpresaUserDTO } from '#dtos/EmpresaUserDetalhes'

import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import VerificationTokenHashService from '#services/verification_token_hash_service'
// import authService from '#services/auth_service'
// import empresaService from '#services/empresa_service'
import { frontendBaseUrl, giveRoleToUser } from '../helpers/Utils.js'
import { clonarPapeisPadrao } from '../helpers/papeis_da_empresa.js'
import pessoa from '#models/pessoa'
import { randomUUID } from 'crypto'
import { semearMetodosPagamento } from '../helpers/metodos_pagamento_padrao.js'
import { semearPostoPadrao } from '../helpers/posto_padrao.js'
import { urlPublicaR2 } from '../helpers/r2_url.js'

export default class empresaRepository {
  baseQuery(trx?: TransactionClientContract) {
    const query = Empresa.query({ client: trx })
    return query
  }

  paginate(page = 1, limit = 20) {
    return this.baseQuery().paginate(page, limit)
  }

  findOrFail(id: string) {
    return this.baseQuery().where('id', id).firstOrFail()
  }

  // create(data: CreateempresaDTO) {
  //   return Empresa.create(data)
  // }

  async update(id: string, data: UpdateempresaDTO) {
    const r = await this.findOrFail(id)
    // Removido: r.useTransaction(trx) — desnecessário, o modelo já está associado à transação
    r.merge(data)
    await r.save()
    return r
  }

  async softDelete(id: string) {
    const r = await this.findOrFail(id)
    // Removido: r.useTransaction(trx)
    r.deletedAt = DateTime.now()
    await r.save()
  }

  async getUnverifiedCompanies(trx?: TransactionClientContract) {
    return this.baseQuery(trx).where('verified', false)
  }

  /**
   * Envia o nome curto da empresa para o email indicado, desde que pertença a um utilizador
   * activo da empresa com aquele NIF. Sem correspondência não faz nada e não falha: quem
   * chama não pode distinguir os dois casos.
   */
  async recuperarAlias({ nif, email }: RecuperarAliasDTO) {
    const empresa = await Empresa.query().where('nif', nif).whereNull('deleted_at').first()
    if (!empresa?.company_alias) return

    const user = await User.query()
      .where('empresa_id', empresa.id)
      .where('email', email)
      .whereNull('deleted_at')
      .first()
    if (!user) return

    // Envia para o endereço gravado, e não para o que veio no pedido.
    await mail.send(
      new RecuperarAliasMail(
        user.email,
        empresa.nome,
        empresa.company_alias,
        `${frontendBaseUrl()}/login`
      )
    )
  }

  /**
   * Remove definitivamente empresas por activar cujo(s) token(s) de activação
   * (`verification_token_hash`, purpose `account_activation`) já expiraram e que não têm
   * nenhum token ainda válido. Usado por `node ace empresa:clean:expired`.
   *
   * Substitui a versão antiga do comando, que filtrava `empresa.verifiyed` (nome errado
   * da coluna) e `empresa.verification_token_expires_at` (coluna que nunca existiu em
   * `empresa` — a expiração vive em `verification_token_hash`); por isso o comando falhava
   * sempre com erro de SQL e nunca chegou a apagar nada.
   */
  async deleteExpiredUnverified(now: DateTime = DateTime.now()) {
    const expiradas = await db
      .from('empresa')
      .where('empresa.verified', false)
      .whereExists((query) => {
        query
          .from('verification_token_hash')
          .whereRaw('verification_token_hash.empresa_id = empresa.id')
          .where('verification_token_hash.purpose', 'account_activation')
          .where('verification_token_hash.verified', false)
          .where('verification_token_hash.verification_token_expires_at', '<', now.toSQL()!)
      })
      .whereNotExists((query) => {
        query
          .from('verification_token_hash')
          .whereRaw('verification_token_hash.empresa_id = empresa.id')
          .where('verification_token_hash.purpose', 'account_activation')
          .where('verification_token_hash.verification_token_expires_at', '>=', now.toSQL()!)
      })
      .select('empresa.id')

    const ids = expiradas.map((e: { id: string }) => e.id)
    if (ids.length === 0) return 0

    // Apagar a empresa NÃO chega para apagar a conta. As chaves estrangeiras de `user` e
    // `pessoa` para `empresa` são `SET NULL` (ver create_users_table/alter_pessoa), por
    // isso o dono da conta e os seus dados pessoais sobreviviam à limpeza — ficavam
    // órfãos, com `empresa_id` a NULL, para sempre. E `verification_token_hash` não tem
    // sequer chave estrangeira: os tokens ficavam todos para trás.
    //
    // Aqui apaga-se o conjunto, pela ordem que as dependências exigem, numa transacção:
    // se alguma parte falhar não fica meia conta apagada.
    return db.transaction(async (trx) => {
      const utilizadores = await trx
        .from('user')
        .whereIn('empresa_id', ids)
        .select('id')
        .then((linhas: { id: string }[]) => linhas.map((l) => l.id))

      // Tokens de activação/recuperação (sem FK — têm de sair à mão).
      await trx
        .from('verification_token_hash')
        .whereIn('empresa_id', ids)
        .orWhereIn('user_id', utilizadores.length > 0 ? utilizadores : [''])
        .delete()

      if (utilizadores.length > 0) {
        // `pessoa` é SET NULL nas duas pontas: sem isto ficariam registos de pessoas sem
        // utilizador nem empresa.
        await trx.from('pessoa').whereIn('user_id', utilizadores).delete()
        await trx.from('user').whereIn('id', utilizadores).delete()
      }

      // O resto do tenant (pos, produtos, clientes, …) sai por CASCADE.
      return trx.from('empresa').whereIn('id', ids).delete()
    })
  }

  async CreateEmpresaUserDetalhes(data: CreateEmpresaUserDTO) {
    const trx = await db.transaction()

    try {
      const verifyTokenS = new VerificationTokenHashService()

      // USER (Model)
      const user = new User()
      user.fill({
        username: data.user_username,
        email: data.user_email,
        password: data.user_password,
      })
      user.useTransaction(trx)
      await user.save()

      // EMPRESA (Model)
      const empresa = new Empresa()
      empresa.fill({
        nome: data.empresa_nome,
        nif: data.empresa_nif,
        company_alias: data.empresa_company_alias,
        contacto: data.empresa_contacto,
        localizacao: data.empresa_localizacao,
        tamanho: data.empresa_tamanho,
        regime_iva: data.empresa_regime_iva,
        inadiplente: data.empresa_inadiplente,
        status: data.empresa_status,
        verified: data.empresa_verified,
        user_id: user.id,
      })
      empresa.useTransaction(trx)
      await empresa.save()

      user.empresa_id = empresa.id
      await user.save()

      // TOKEN (Service)
      const token = await verifyTokenS.createToken(
        {
          user_id: user.id,
          empresa_id: empresa.id,
          purpose: 'account_activation',
        },
        trx
      )

      // A empresa recebe a SUA cópia dos papéis padrão antes de o dono levar o
      // papel de Admin — que é agora o Admin desta empresa, não um Admin
      // partilhado por todos os inquilinos. Tem de ser por esta ordem: sem os
      // clones, `giveRoleToUser` não encontra "Admin" no âmbito desta empresa e
      // rebenta (de propósito — antes punha `papel_id: ''` e falhava com um erro
      // de chave estrangeira que não dizia nada).
      //
      // Dentro da transacção pela mesma razão que os métodos de pagamento: uma
      // empresa sem papéis não tem administrador e ninguém consegue entrar nela.
      // Ou nasce completa, ou não nasce.
      await clonarPapeisPadrao(empresa.id, trx)

      await giveRoleToUser(user, 'Admin', trx)

      // Métodos de pagamento tradicionais. Dentro da transacção de propósito: uma
      // empresa criada sem eles não consegue fechar vendas (ver o comentário em
      // metodos_pagamento_padrao.ts), por isso ou nasce completa ou não nasce.
      await semearMetodosPagamento(empresa.id, trx)

      // O primeiro posto de atendimento. Mesma razão, mesma transacção: sem um `pos` a
      // empresa não abre caixa, não vende e não recebe stock — e um Vendedor fica preso
      // no ecrã de escolher PDV, a olhar para uma lista vazia que só um Admin podia
      // encher. Ver `app/helpers/posto_padrao.ts`.
      //
      // O email é o da conta que registou a empresa: `empresa` não tem coluna de email
      // (ver `empresaDoUtilizador` em auth_repository.ts), e é esse o contacto
      // institucional em todo o resto do sistema.
      await semearPostoPadrao(empresa, user.email, trx)

      await trx.commit()

      // -----------------------------
      // Fora da transação: Pessoa + Foto
      // -----------------------------
      let imageUrl: string
      if (data.dados_foto) {
        const file = data.dados_foto
        const fileName = `${randomUUID()}.${file.extname}`
        const imagePath = `images/profile/${fileName}`
        await file.moveToDisk(imagePath)

        imageUrl = urlPublicaR2(imagePath)
      } else {
        // Imagem padrão
        imageUrl = urlPublicaR2('images/default-user.png')
      }

      const p = await pessoa.create({
        nome: data.dados_nome,
        sobrenome: data.dados_sobrenome,
        img_url: imageUrl,
        user_id: user.id,
        empresa_id: empresa.id,
      })

      return { user, empresa, token, p }
    } catch (error) {
      await trx.rollback()
      console.error('Erro ao criar empresa + user:', error)
      throw error
    }
  }
}
