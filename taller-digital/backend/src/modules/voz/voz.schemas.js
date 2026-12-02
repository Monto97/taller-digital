const { z } = require('zod');

const texto = z.object({
  texto: z.string().trim().min(1, 'Escribí lo que dictarías.').max(2000),
});

module.exports = { texto };
