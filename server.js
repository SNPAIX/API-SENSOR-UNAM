const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Credenciales duplicadas para el acceso al servidor en Render
const AUTH_USER = process.env.AUTH_USER || 'estuv';
const AUTH_PASS = process.env.AUTH_PASS || 'oknwsx2026unam';

function requireBasicAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.set('WWW-Authenticate', 'Basic realm="Acceso Panel UNAM - Render"');
    return res.status(401).send('Autenticación requerida para acceder al servidor.');
  }

  const base64Credentials = authHeader.split(' ')[1];
  const credentials = Buffer.from(base64Credentials, 'base64').toString('utf8');
  const [username, password] = credentials.split(':');

  if (username === AUTH_USER && password === AUTH_PASS) {
    return next();
  }

  res.set('WWW-Authenticate', 'Basic realm="Acceso Panel UNAM - Render"');
  return res.status(401).send('Usuario o contraseña incorrectos.');
}

app.use(cors());
app.use(express.json());
app.use(requireBasicAuth);
app.use(express.static(__dirname));

let sensorData = {
  t: null,
  p: null,
  h: null,
  H: [],
  gps: { fix: false, lat: null, lon: null, alt: null, sats: 0, hora: null },
  trk: []
};

app.post('/api/sensores', (req, res) => {
  const data = req.body;
  if (!data) {
    return res.status(400).json({ error: 'Datos no válidos' });
  }

  sensorData.t = data.t ?? sensorData.t;
  sensorData.p = data.p ?? sensorData.p;
  sensorData.h = data.h ?? sensorData.h;

  sensorData.H.push({
    t: sensorData.t,
    p: sensorData.p,
    h: sensorData.h
  });
  if (sensorData.H.length > 120) {
    sensorData.H.shift();
  }

  if (data.gps) {
    sensorData.gps = {
      fix: Boolean(data.gps.fix),
      lat: data.gps.lat ?? null,
      lon: data.gps.lon ?? null,
      alt: data.gps.alt ?? null,
      sats: data.gps.sats ?? 0,
      hora: data.gps.hora ?? null
    };

    if (sensorData.gps.fix && sensorData.gps.lat !== null && sensorData.gps.lon !== null) {
      sensorData.trk.push([sensorData.gps.lat, sensorData.gps.lon]);
      if (sensorData.trk.length > 120) {
        sensorData.trk.shift();
      }
    }
  }

  res.status(200).json({ message: 'Datos guardados correctamente' });
});

app.get('/api/sensores', (req, res) => {
  res.json(sensorData);
});

app.post('/api/limpiar', (req, res) => {
  sensorData = {
    t: null,
    p: null,
    h: null,
    H: [],
    gps: { fix: false, lat: null, lon: null, alt: null, sats: 0, hora: null },
    trk: []
  };
  res.status(200).json({ message: 'Historial limpiado' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor en línea en el puerto ${PORT}`);
});
