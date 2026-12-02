const express = require('express');
const { rateLimit } = require('express-rate-limit');
const validate = require('../../middlewares/validate');
const AppError = require('../../utils/AppError');
const schemas = require('./voz.schemas');
const service = require('./voz.service');

// Se monta detrás de requireAuth en app.js: acá req.auth ya existe.
const router = express.Router();

// Cada dictado se paga (transcripción + Claude): un límite por usuario evita sorpresas en la factura.
const limitadorIA = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `usuario-${req.auth.usuarioId}`,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (_req, res) => res.status(429).json({
    error: { codigo: 'DEMASIADOS_INTENTOS', mensaje: 'Demasiados dictados seguidos. Esperá un minuto.' },
  }),
});

router.get('/estado', (_req, res) => {
  res.json(service.estado());
});

// El body es el audio tal como lo grabó el navegador (Content-Type audio/webm, audio/mp4...).
router.post('/recepcion', limitadorIA, express.raw({ type: 'audio/*', limit: '10mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    throw new AppError(400, 'AUDIO_VACIO', 'Mandá el audio en el body, con Content-Type audio/...');
  }
  res.json(await service.recepcionPorAudio(req.auth.tallerId, req.body, req.get('content-type')));
});

// Lo mismo, pero con el texto ya escrito: para probar sin micrófono.
router.post('/recepcion/texto', limitadorIA, validate({ body: schemas.texto }), async (req, res) => {
  res.json(await service.recepcionPorTexto(req.auth.tallerId, req.datos.body.texto));
});

module.exports = router;
