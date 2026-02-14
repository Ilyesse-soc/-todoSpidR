const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const ROOT_DIR = __dirname;
const DATA_DIR = process.env.SPIDR_DATA_DIR
  ? path.resolve(process.env.SPIDR_DATA_DIR)
  : (process.env.RENDER ? path.join('/tmp', 'spidr-data') : path.join(ROOT_DIR, 'data'));
const DATA_FILE = path.join(DATA_DIR, 'spidr_tasks_v1.json');

const ALLOWED_CATS = new Set([
  'urgent', 'devis', 'facture', 'contrat', 'paiement', 'rappel', 'relance', 'synthese', 'autre'
]);

const INITIAL_TASKS = [
  { text: "Analyser les conversations où le dernier message n'est pas moi — depuis X heures/jours", cat: "urgent", note: "Qui attend une réponse de moi ?", done: false },
  { text: "Filtrer messages contenant : urgent, devis, facture, contrat, paiement", cat: "facture", note: "Messages non lus critiques", done: false },
  { text: "Synthèse de la journée — commande : \"Ma journée\"", cat: "synthese", note: "RDV, messages en attente, audios non lus, tâches", done: false },
  { text: "Relance intelligente — commande : \"Relance [Nom]\"", cat: "relance", note: "Analyse dernière discussion → génère message → demande confirmation → envoie", done: false },
  { text: "Recherche dans les conv — ex : \"Quand ai-je parlé de marketing avec Paul ?\"", cat: "autre", note: "Recherche dans l'historique des conversations", done: false },
  { text: "Rappels intelligents — commande : \"Rappelle-moi de relancer ce client dans 3 jours\"", cat: "rappel", note: "Création rappel + notification WhatsApp", done: false },
  { text: "Système de persistence des données — rien ne part au rafraîchissement", cat: "autre", note: "LocalStorage / backend sync", done: false },
  { text: "Animation de surlignement vert quand une tâche est complétée", cat: "urgent", note: "Done → animation verte | Non-faites → restent en rouge", done: false },
  { text: "CRUD complet pour la gestion des tâches", cat: "autre", note: "Create, Read, Update, Delete", done: false },
  { text: "Profil 'Tâche team SpidR' avec image ppspidr", cat: "autre", note: "Header profil visible en haut", done: false },
];

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeaders(),
  });
  res.end(payload);
}

function text(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    ...corsHeaders(),
  });
  res.end(body);
}

function corsHeaders() {
  // Allows loading the HTML from the same server (default)
  // and also allows calling the API from file:// or other origins if needed.
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function guessContentType(p) {
  const ext = path.extname(p).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.svg') return 'image/svg+xml; charset=utf-8';
  return 'application/octet-stream';
}

function safeJoin(root, reqPath) {
  const decoded = decodeURIComponent(reqPath);
  const clean = decoded.replace(/\0/g, '');
  const joined = path.join(root, clean);
  const normalizedRoot = path.resolve(root) + path.sep;
  const normalizedJoined = path.resolve(joined);
  if (!normalizedJoined.startsWith(normalizedRoot)) return null;
  return normalizedJoined;
}

let writeLock = Promise.resolve();

async function ensureDataFile() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  try {
    await fsp.access(DATA_FILE, fs.constants.F_OK);
  } catch {
    const now = new Date().toISOString();
    const seeded = INITIAL_TASKS.map((t, i) => ({
      id: Date.now() + i,
      text: t.text,
      cat: t.cat,
      note: t.note,
      done: !!t.done,
      createdAt: now,
      createdBy: '',
      updatedAt: now,
      updatedBy: '',
    }));
    await fsp.writeFile(DATA_FILE, JSON.stringify(seeded, null, 2), 'utf8');
  }
}

async function readTasks() {
  await ensureDataFile();
  const raw = await fsp.readFile(DATA_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeTasks(tasks) {
  await ensureDataFile();
  await fsp.writeFile(DATA_FILE, JSON.stringify(tasks, null, 2), 'utf8');
}

function normalizeInitials(s) {
  const raw = String(s || '').trim().toUpperCase();
  const cleaned = raw.replace(/[^A-Z0-9]/g, '').slice(0, 4);
  return cleaned;
}

function sanitizeText(s, maxLen) {
  const t = String(s || '').trim();
  if (!t) return '';
  return t.slice(0, maxLen);
}

function makeId() {
  return Date.now() + Math.floor(Math.random() * 10000);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return null;
  return JSON.parse(raw);
}

async function handleMutate(body) {
  const type = String(body?.type || '');
  const payload = body?.payload || {};
  const by = normalizeInitials(body?.by || '');
  if (!by) throw new Error('Missing initials');

  return writeLock = writeLock.then(async () => {
    let tasks = await readTasks();
    const now = new Date().toISOString();

    if (type === 'add') {
      const text = sanitizeText(payload.text, 300);
      if (!text) throw new Error('Text required');
      const cat = ALLOWED_CATS.has(payload.cat) ? payload.cat : 'autre';
      const note = sanitizeText(payload.note, 600);
      const task = {
        id: makeId(),
        text,
        cat,
        note,
        done: false,
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      };
      tasks.unshift(task);
      await writeTasks(tasks);
      return tasks;
    }

    if (type === 'toggle') {
      const id = Number(payload.id);
      const done = !!payload.done;
      const idx = tasks.findIndex(t => Number(t.id) === id);
      if (idx < 0) throw new Error('Not found');
      tasks[idx] = {
        ...tasks[idx],
        done,
        updatedAt: now,
        updatedBy: by,
      };
      await writeTasks(tasks);
      return tasks;
    }

    if (type === 'edit') {
      const id = Number(payload.id);
      const idx = tasks.findIndex(t => Number(t.id) === id);
      if (idx < 0) throw new Error('Not found');
      const text = sanitizeText(payload.text, 300);
      if (!text) throw new Error('Text required');
      const cat = ALLOWED_CATS.has(payload.cat) ? payload.cat : tasks[idx].cat;
      const note = sanitizeText(payload.note, 600);

      tasks[idx] = {
        ...tasks[idx],
        text,
        cat,
        note,
        updatedAt: now,
        updatedBy: by,
      };
      await writeTasks(tasks);
      return tasks;
    }

    if (type === 'delete') {
      const id = Number(payload.id);
      const before = tasks.length;
      tasks = tasks.filter(t => Number(t.id) !== id);
      if (tasks.length === before) throw new Error('Not found');
      await writeTasks(tasks);
      return tasks;
    }

    throw new Error('Unknown mutation type');
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/tasks') {
      const tasks = await readTasks();
      json(res, 200, tasks);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/mutate') {
      const body = await readJsonBody(req);
      const tasks = await handleMutate(body);
      json(res, 200, tasks);
      return;
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const filePath = path.join(ROOT_DIR, 'spidr-todo.html');
      const buf = await fsp.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        ...corsHeaders(),
      });
      res.end(buf);
      return;
    }

    // Static file serving (only within ROOT_DIR)
    if (req.method === 'GET') {
      const filePath = safeJoin(ROOT_DIR, url.pathname);
      if (!filePath) {
        text(res, 403, 'Forbidden');
        return;
      }
      const stat = await fsp.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        text(res, 404, 'Not found');
        return;
      }
      const buf = await fsp.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': guessContentType(filePath),
        'Cache-Control': 'no-store',
        ...corsHeaders(),
      });
      res.end(buf);
      return;
    }

    text(res, 405, 'Method not allowed');
  } catch (err) {
    const msg = err && err.message ? err.message : 'Server error';
    json(res, 500, { error: msg });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`SpidR server running on http://localhost:${PORT}`);
  console.log('Open it on your phone with: http://<YOUR_PC_IP>:' + PORT);
});
