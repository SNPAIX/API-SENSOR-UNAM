const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync'); // npm install express cors multer csv-parse

const app = express();
const PORT = process.env.PORT || 3000;

const AUTH_USER = process.env.AUTH_USER || 'estuv';
const AUTH_PASS = process.env.AUTH_PASS || 'uv_gen24';
const WRITE_PASSWORD = process.env.WRITE_PASSWORD || 'uv_seccion2_iie';

const DATA_DIR = process.env.DATA_DIR || __dirname;
const DATA_FILE = path.join(DATA_DIR, 'lecturas.json');

function loadReadings() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('Error leyendo lecturas.json:', err.message);
  }
  return [];
}

function saveReadings(data) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error guardando lecturas.json:', err.message);
  }
}

const readings = loadReadings();

function requireBasicAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.set('WWW-Authenticate', 'Basic realm="Acceso Panel UV - Render"');
    return res.status(401).send('Autenticación requerida para acceder al servidor.');
  }

  const base64Credentials = authHeader.split(' ')[1];
  const credentials = Buffer.from(base64Credentials, 'base64').toString('utf8');
  const [username, password] = credentials.split(':');

  if (username === AUTH_USER && password === AUTH_PASS) {
    return next();
  }

  res.set('WWW-Authenticate', 'Basic realm="Acceso Panel UV - Render"');
  return res.status(401).send('Usuario o contraseña incorrectos.');
}

function requireWritePassword(req, res, next) {
  const provided = String(
    req.headers['x-write-password'] ||
    req.body?.writePassword ||
    ''
  ).trim();

  if (!provided || provided !== WRITE_PASSWORD) {
    return res.status(401).json({ error: 'Contraseña de escritura incorrecta' });
  }
  next();
}

app.use(cors());
app.use(express.json());
app.use(requireBasicAuth);
app.use(express.static(__dirname));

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

app.get('/api/lecturas', (req, res) => {
  res.json({ actual: readings[readings.length - 1] || null, historial: readings });
});

app.post('/api/verificar-editor', requireWritePassword, (req, res) => {
  res.json({ ok: true });
});

app.post('/api/lectura-manual', requireWritePassword, (req, res) => {
  const b = req.body || {};
  const registro = {
    Timestamp_Recepcion: new Date().toISOString().replace('T', ' ').slice(0, 19),
    Fecha_Hora_GPS: String(b.Fecha_Hora_GPS || new Date().toISOString().slice(11, 19)),
    Temperatura_C: Number(b.Temperatura_C),
    Humedad_pct: Number(b.Humedad_pct),
    Presion_hPa: Number(b.Presion_hPa),
    Latitud: Number(b.Latitud),
    Longitud: Number(b.Longitud),
    Altitud_m: Number(b.Altitud_m),
    Velocidad_kmh: Number(b.Velocidad_kmh ?? 0),
  };

  const hayInvalido = [
    registro.Temperatura_C,
    registro.Humedad_pct,
    registro.Presion_hPa,
    registro.Latitud,
    registro.Longitud,
    registro.Altitud_m,
    registro.Velocidad_kmh,
  ].some((n) => Number.isNaN(n));

  if (hayInvalido) {
    return res.status(400).json({ error: 'Valores numéricos inválidos en la lectura manual' });
  }

  readings.push(registro);
  saveReadings(readings);
  res.json({ ok: true, agregados: 1 });
});

app.post('/api/limpiar', requireWritePassword, (req, res) => {
  readings.length = 0;
  saveReadings(readings);
  res.json({ ok: true, message: 'Historial limpiado' });
});

app.post('/api/upload-csv', requireWritePassword, upload.single('archivo'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No se recibió ningún archivo CSV' });
  }

  const csvText = req.file.buffer.toString('utf-8');
  let records;
  try {
    records = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  } catch (err) {
    return res.status(400).json({ error: 'CSV mal formado o no válido' });
  }

  if (records.length === 0) {
    return res.status(400).json({ error: 'El CSV está vacío' });
  }

  const fileCols = Object.keys(records[0]);
  const missing = REQUIRED_COLUMNS.filter((col) => !fileCols.includes(col));
  if (missing.length > 0) {
    return res.status(400).json({
      error: `Faltan columnas requeridas: ${missing.join(', ')}`,
    });
  }

  const timestampRecepcion = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const nuevosRegistros = records.map((row) => ({
    Timestamp_Recepcion: timestampRecepcion,
    Fecha_Hora_GPS: String(row.Fecha_Hora_GPS),
    Temperatura_C: Number(row.Temperatura_C),
    Humedad_pct: Number(row.Humedad_pct),
    Presion_hPa: Number(row.Presion_hPa),
    Latitud: Number(row.Latitud),
    Longitud: Number(row.Longitud),
    Altitud_m: Number(row.Altitud_m),
    Velocidad_kmh: Number(row.Velocidad_kmh),
  }));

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
  saveReadings(readings);
  res.json({ ok: true, agregados: nuevosRegistros.length });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor corriendo en el puerto ${PORT}`);
});