import NifRepository from '#repositories/nif_repository'

export default class NifService {
  repo = new NifRepository()

  consultar(nif: string, opcoes?: { force?: boolean }) {
    return this.repo.consultar(nif, opcoes)
  }

  /** Como `consultar`, mas um particular vem com o que o bilhete de identidade diz dele. */
  consultarComDetalhe(nif: string, opcoes?: { force?: boolean }) {
    return this.repo.consultarComDetalhe(nif, opcoes)
  }
}
