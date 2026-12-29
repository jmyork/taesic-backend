import { BaseMail } from '@adonisjs/mail'

import { remetente } from '#mails/remetente'

/** Email com o nome curto da empresa (`empresa_repository.recuperarAlias()`). */
export default class RecuperarAliasMail extends BaseMail {
  constructor(
    private readonly destinatario: string,
    private readonly nomeDaEmpresa: string,
    private readonly companyAlias: string,
    private readonly loginUrl: string
  ) {
    super()
  }

  prepare() {
    this.message
      .to(this.destinatario)
      .from(remetente())
      .subject('O nome curto da sua empresa — Taesic')
      .htmlView('emails/recuperar_alias', {
        nomeDaEmpresa: this.nomeDaEmpresa,
        companyAlias: this.companyAlias,
        loginUrl: this.loginUrl,
        year: new Date().getFullYear(),
      })
  }
}
