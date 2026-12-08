const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const rooms = new Map();

const srv = http.createServer((q, r) => {
  let f = q.url.split('?')[0];
  if (f === '/status') {
    let players = 0;
    rooms.forEach(rm => players += rm.size);
    r.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return r.end(JSON.stringify({ players, rooms: rooms.size }));
  }
  if (f === '/') f = '/index.html';
  const p = path.join(__dirname, 'public', path.normalize(f).replace(/^(\.\.[\/\\])+/, ''));
  fs.readFile(p, (e, d) => {
    if (e) { r.writeHead(404); return r.end('Not found'); }
    r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    r.end(d);
  });
});

const wss = new WebSocketServer({ server: srv });
let nid = 1;
const send = (c, m) => { if (c.readyState === 1) c.send(JSON.stringify(m)); };
const all = (room, m) => room.forEach(c => send(c, m));
const bc = (ws, m) => ws.room && ws.room.forEach(c => { if (c !== ws) send(c, m); });
const info = c => ({ id: c.id, name: c.name, k: c.k, d: c.d });
// admin levels: 2 = full admin (بلال), 1 = limited admin (شوربجي: fly, teleport, move buildings)
const levelOf = c => {
  c = String(c || '').replace(/\s+/g, '').toLowerCase();
  return (c === 'بلال' || c === 'bilal') ? 2 : (c === 'شوربجي' || c === 'shorbaji') ? 1 : 0;
};
const MAXP = 16;

wss.on('connection', ws => {
  ws.id = nid++; ws.room = null; ws.admin = 0;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join') {
      if (ws.room) return;
      let code;
      if (m.code === 'public') {            // open server: first public room that is not full
        let n = 1;
        while (rooms.has('P' + n) && rooms.get('P' + n).size >= MAXP) n++;
        code = 'P' + n;
      } else code = String(m.code || '').replace(/\D/g, '').slice(0, 6) || '0000';
      if (!rooms.has(code)) { const r = new Set(); r.moved = {}; r.seed = Math.floor(Math.random() * 1e9); rooms.set(code, r); }
      const room = rooms.get(code);
      if (room.size >= MAXP) return send(ws, { t: 'full' });
      ws.room = room; ws.code = code; ws.k = 0; ws.d = 0;
      if (!room.host || room.host.readyState !== 1) room.host = ws;   // the host runs the bots
      ws.name = String(m.name || 'Player').slice(0, 12);
      ws.admin = levelOf(m.sec);
      send(ws, { t: 'welcome', id: ws.id, code, admin: ws.admin, host: room.host === ws, moved: room.moved, seed: room.seed, players: [...room].map(info) });
      room.add(ws);
      bc(ws, { t: 'join', p: info(ws) });
    } else if (ws.room) {
      m.id = ws.id;
      if (m.t === 'state' || m.t === 'fx') bc(ws, m);
      else if (m.t === 'bots') { if (ws === ws.room.host) bc(ws, m); }                 // bot positions from the host
      else if (m.t === 'bhit') {                                                        // a player shot a bot -> host applies it
        const h = ws.room.host;
        if (h && Number.isInteger(m.to) && m.to >= 1000 && m.dmg > 0 && m.dmg <= 500 && (m.dmg <= 100 || ws.admin >= 2)) send(h, { t: 'bhit', id: m.to, dmg: m.dmg, by: ws.id });
      } else if (m.t === 'bhurt') {                                                     // a bot shot a player (sent by host)
        if (ws === ws.room.host && m.dmg > 0 && m.dmg <= 40) { const tg = [...ws.room].find(c => c.id === m.to); if (tg) send(tg, { t: 'hurt', dmg: m.dmg, by: m.as }); }
      } else if (m.t === 'bkill') {                                                     // a player killed a bot (sent by host)
        if (ws === ws.room.host) { const k = [...ws.room].find(c => c.id === m.by); if (k) k.k++; all(ws.room, { t: 'kill', victim: m.victim, by: m.by, players: [...ws.room].map(info) }); }
      } else if (m.t === 'bcmd') {                                                      // admin bot commands -> host
        if (ws.admin >= 2 && ws.room.host) send(ws.room.host, { t: 'bcmd', c: m.c, n: m.n, v: m.v });
      } else if (m.t === 'hit') {
        const tg = [...ws.room].find(c => c.id === m.to);
        if (tg && m.dmg > 0 && m.dmg <= 500 && (m.dmg <= 100 || ws.admin >= 2)) send(tg, { t: 'hurt', dmg: m.dmg, by: ws.id });
      } else if (m.t === 'mv') {
        if (ws.admin >= 1 && Number.isInteger(m.i) && m.i >= 0 && m.i < 128 && isFinite(m.x) && isFinite(m.z)) {
          ws.room.moved[m.i] = { x: m.x, z: m.z };
          bc(ws, { t: 'mv', i: m.i, x: m.x, z: m.z });
        }
      } else if (m.t === 'newmap') {        // admin: new random map for everyone in the room
        if (ws.admin >= 2) { const seed = Number.isInteger(m.seed) ? Math.abs(m.seed) % 1e9 : Math.floor(Math.random() * 1e9); ws.room.seed = seed; ws.room.moved = {}; all(ws.room, { t: 'newmap', seed }); }
      } else if (m.t === 'kick') {          // full admin: remove a player from the room
        if (ws.admin >= 2) { const tg = [...ws.room].find(c => c.id === m.to); if (tg && tg !== ws) { send(tg, { t: 'kicked' }); setTimeout(() => tg.close(), 200); } }
      } else if (m.t === 'dead') {
        const k = [...ws.room].find(c => c.id === m.by);
        ws.d++; if (k && k !== ws) k.k++;
        all(ws.room, { t: 'kill', victim: ws.id, by: m.by, players: [...ws.room].map(info) });
      }
    }
  });
  ws.on('close', () => {
    if (!ws.room) return;
    ws.room.delete(ws);
    if (ws.room.host === ws) { ws.room.host = [...ws.room][0] || null; if (ws.room.host) send(ws.room.host, { t: 'host' }); }
    bc(ws, { t: 'leave', id: ws.id });
    if (!ws.room.size) rooms.delete(ws.code);
  });
});

srv.listen(process.env.PORT || 3000, () => console.log('ROZAA ARENA running on port ' + (process.env.PORT || 3000)));
