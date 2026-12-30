import { Exception } from '@adonisjs/core/exceptions'

export default class LimiteDeChavesException extends Exception {
  static status = 400
  static code = 'LIMITE_DE_CHAVES'
  static message = 'Já tem 10 chaves activas. Revogue uma antes de criar outra.'
}
