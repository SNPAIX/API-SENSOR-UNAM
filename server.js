const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync'); // npm install multer csv-parse

const app = express();
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

const REQUIRED_COLUMNS = [
  'Fecha_Hora_GPS',
  'Temperatura_C',
  'Humedad_pct',
  'Presion_hPa',
  'Latitud',
  'Longitud',
  'Altitud_m',
  'Velocidad_kmh',
];

const WRITE_PASSWORD = process.env.WRITE_PASSWORD || 'cambia_esta_clave_escritura';

function requireWritePassword(req, res, next) {
  const provided =
    req.headers['x-write-password'] ||
    req.body?.writePassword ||
    '';

  if (!provided || provided !== WRITE_PASSWORD) {
    return res.status(401).json({ error: 'Contraseña de escritura incorrecta' });
  }
  next();
}

// Al entrar, el usuario solo consulta (lectura)
app.get('/api/lecturas', (req, res) => {
  // Devuelve historial y última lectura sin requerir clave de escritura
  res.json({ actual: readings[readings.length - 1] || null, historial: readings });
});

// Subida de archivo CSV (requiere segunda contraseña)
app.post('/api/upload-csv', requireWritePassword, upload.single('archivo'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No se recibió ningún archivo CSV' });
  }

  const csvText = req.file.buffer.toString('utf-8');
  const records = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  if (records.length === 0) {
    return res.status(400).json({ error: 'El CSV está vacío' });
  }

  // Validar que existan las 8 columnas requeridas (ignorando Timestamp_Recepcion y Trama_Hex_Cruda)
  const fileCols = Object.keys(records[0]);
  const missing = REQUIRED_COLUMNS.filter((col) => !fileCols.includes(col));
  if (missing.length > 0) {
    return res.status(400).json({
      error: `Faltan columnas requeridas: ${missing.join(', ')}`,
    });
  }

  const timestampRecepcion = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const nuevosRegistros = records.map((row) => ({
    Timestamp_Recepcion: timestampRecepcion, // Se genera en servidor si tu tabla lo usa internamente
    Fecha_Hora_GPS: String(row.Fecha_Hora_GPS),
    Temperatura_C: Number(row.Temperatura_C),
    Humedad_pct: Number(row.Humedad_pct),
    Presion_hPa: Number(row.Presion_hPa),
    Latitud: Number(row.Latitud),
    Longitud: Number(row.Longitud),
    Altitud_m: Number(row.Altitud_m),
    Velocidad_kmh: Number(row.Velocidad_kmh),
  }));

  // Validar que los campos numéricos no sean NaN
  const invalidRow = nuevosRegistros.find((r) =>
    [
      r.Temperatura_C,
      r.Humedad_pct,
      r.Presion_hPa,
      r.Latitud,
      r.Longitud,
      r.Altitud_m,
      r.Velocidad_kmh,
    ].some((n) => Number.isNaN(n))
  );

  if (invalidRow) {
    return res.status(400).json({ error: 'Hay valores no numéricos en alguna fila del CSV' });
  }

  readings.push(...nuevosRegistros);
  res.json({ ok: true, agregados: nuevosRegistros.length });
});