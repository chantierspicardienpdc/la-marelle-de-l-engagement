// Serveur local : sert le site et fait tourner Code.gs sur le faux Google. Usage : node test/serveur.js [port]
const http = require('http'), fs = require('fs'), path = require('path');
const g = require('./faux-google').creer(); g.installer();
const site = path.join(__dirname, '../docs'), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (req.method === 'POST' && u === '/api') { let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json'); res.end(g.env.__api.doPost({ postData: { contents: b } }).getContent()); }); return; }
  if (u === '/__mail') { res.end(JSON.stringify(g.mails[g.mails.length - 1] || null)); return; }
  if (u === '/__role') { const q = new URL(req.url, 'http://x').searchParams; const sh = g.sheets['Bénévoles']._data; const r = sh.find(x => x[0] === q.get('email')); if (r) r[3] = q.get('role'); res.end('ok'); return; }
  if (u === '/__quete') { const q = new URL(req.url, 'http://x').searchParams, j = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
    g.env.__api.doPost({ postData: { contents: '{"fn":"config"}' } }); g.sheets['Quêtes']._data.push([q.get('nom'), q.get('action'), j(-2), j(10), Number(q.get('bonus'))]); res.end('ok'); return; }
  if (u === '/__dates') { const q = new URL(req.url, 'http://x').searchParams, j = n => { const d = new Date(); d.setDate(d.getDate() + Number(n)); return d; };   // fenêtre d'un défi daté, en jours autour d'aujourd'hui
    const sh = g.sheets['Actions']._data, l = sh.find(x => x[0] === q.get('id')); l[sh[0].indexOf('debut')] = j(q.get('debut')); l[sh[0].indexOf('fin')] = j(q.get('fin')); res.end('ok'); return; }
  if (u === '/__evenement') { const q = new URL(req.url, 'http://x').searchParams; g.appel('config', {}); g.sheets['Événements']._data.push([q.get('titre'), q.get('date'), q.get('antenne') || '', '', '', '']); res.end('ok'); return; }
  if (u === '/__cellule') { const q = new URL(req.url, 'http://x').searchParams, v = q.get('v');   // écrit une cellule : onglet, ligne et colonne (à partir de 0), valeur
    g.sheets[q.get('onglet')]._data[Number(q.get('ligne'))][Number(q.get('col'))] = isNaN(Number(v)) ? v : Number(v); res.end('ok'); return; }
  if (u === '/config.js') { res.setHeader('Content-Type', types['.js']); res.end("window.HF_CONFIG={api:'/api'};"); return; }
  if (u === '/mur.jpg' && !fs.existsSync(path.join(site, 'mur.jpg'))) { res.setHeader('Content-Type', 'image/jpeg'); fs.createReadStream(path.join(__dirname, 'mur-essai.jpg')).pipe(res); return; }   // image d'essai tant que le site n'a pas la sienne
  const f = path.join(site, u === '/' ? 'index.html' : u);
  if (!f.startsWith(site) || !fs.existsSync(f)) { res.statusCode = 404; res.end('404'); return; }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res);
}).listen(Number(process.argv[2]) || 8123, () => console.log('prêt'));
