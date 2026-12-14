import router from '@adonisjs/core/services/router'
import { otpRequestThrottle, otpConfirmThrottle, nifPublicThrottle } from '#start/limiter'
import { controllers } from '#generated/controllers'

router.post('api/promotores/registo', [controllers.Promotor, 'registoPublico'])
router.post('api/promotores/otp/pedir', [controllers.PromotorAuth, 'pedirOtp']).use(otpRequestThrottle)
router.post('api/promotores/otp/confirmar', [controllers.PromotorAuth, 'confirmarOtp']).use(otpConfirmThrottle)
router.get('api/promotores/painel/resumo', [controllers.PromotorPainel, 'resumo'])
router.get('api/promotores/painel/produtos', [controllers.PromotorPainel, 'produtos'])

router.get('api/catalogo/produtos', [controllers.CatalogoPublico, 'produtos'])
router.get('api/p/:codigo_perfil', [controllers.CatalogoPublico, 'perfil'])

router
  .get('api/nif/:nif', [controllers.Nif, 'consultar'])
  .where('nif', /^[a-zA-Z0-9]+$/)
  .use(nifPublicThrottle)
  .as('public_nif.consultar')
