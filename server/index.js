import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  createRoom, authenticate, snapshot, claimTeam, placeBid, recordPass,
  hostControl, submitLineup, submitNominations, regenerateParticipantCode,
  markParticipantConnected, processDueTimers, getPlayerPool, getTeamMetadata
} from './game.js';
import { db } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true },
  pingInterval: 20000,
  pingTimeout: 45000,
  maxHttpBufferSize: 1e6
});

app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.use(express.json({ limit: '256kb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ipl-2027-mock-auction', time: new Date().toISOString() }));
app.get('/api/players', (_req, res) => res.json(getPlayerPool()));
app.get('/api/teams', (_req, res) => res.json(getTeamMetadata()));
app.post('/api/rooms', (req, res) => {
  try {
    const room = createRoom(String(req.body?.name || 'IPL 2027 Mini Auction').trim().slice(0, 70));
    res.status(201).json(room);
  } catch (error) {
    console.error('Room creation failed', error);
    res.status(500).json({ error: 'Could not create the auction room.' });
  }
});

const dist = path.join(root, 'dist');
if (process.env.NODE_ENV === 'production' || fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}

const participantSockets = new Map();
function emitRoom(roomId) {
  io.to(`room:${roomId}`).emit('room:state', snapshot(roomId));
}
function ackReply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}
function fail(ack, error) {
  ackReply(ack, { ok: false, error: error?.message || 'Something went wrong.' });
}
function requireRoom(socket) {
  if (!socket.data.roomId || !socket.data.role) throw new Error('Join an auction room first.');
}
function requireHost(socket) {
  requireRoom(socket);
  if (socket.data.role !== 'host') throw new Error('Only the host can perform this action.');
}
function requireParticipantTeam(socket) {
  requireRoom(socket);
  if (socket.data.role !== 'participant') throw new Error('Use a participant session to bid for your own team.');
  const p = db.prepare('SELECT team_code FROM participants WHERE id = ? AND room_id = ?').get(socket.data.participantId, socket.data.roomId);
  if (!p?.team_code) throw new Error('Claim a team before bidding.');
  socket.data.teamCode = p.team_code;
  return p.team_code;
}

io.on('connection', (socket) => {
  socket.on('room:authenticate', (payload = {}, ack) => {
    try {
      const auth = authenticate(payload);
      socket.data.roomId = auth.roomId;
      socket.data.role = auth.role;
      socket.data.participantId = auth.participantId;
      socket.data.teamCode = auth.teamCode;
      socket.data.displayName = auth.displayName;
      socket.join(`room:${auth.roomId}`);
      if (auth.role === 'participant') {
        const oldSocketId = participantSockets.get(auth.participantId);
        if (oldSocketId && oldSocketId !== socket.id) {
          const oldSocket = io.sockets.sockets.get(oldSocketId);
          oldSocket?.disconnect(true);
        }
        participantSockets.set(auth.participantId, socket.id);
        markParticipantConnected(auth.participantId, true);
      }
      ackReply(ack, {
        ok: true,
        role: auth.role,
        displayName: auth.displayName,
        participantId: auth.participantId,
        teamCode: auth.teamCode,
        accessCode: auth.accessCode || undefined,
        snapshot: snapshot(auth.roomId)
      });
      emitRoom(auth.roomId);
    } catch (error) {
      fail(ack, error);
    }
  });

  socket.on('team:claim', (payload = {}, ack) => {
    try {
      requireRoom(socket);
      if (socket.data.role !== 'participant') throw new Error('The host does not need to claim a team.');
      const result = claimTeam(socket.data.roomId, socket.data.participantId, payload.teamCode);
      socket.data.teamCode = result.teamCode;
      ackReply(ack, { ok: true, teamCode: result.teamCode });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('auction:bid', (_payload = {}, ack) => {
    try {
      requireRoom(socket);
      const teamCode = socket.data.role === 'host' ? String(_payload.teamCode || '').toUpperCase() : requireParticipantTeam(socket);
      const result = placeBid(socket.data.roomId, teamCode, socket.data.role === 'host');
      ackReply(ack, { ok: true, ...result });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('auction:pass', (_payload = {}, ack) => {
    try {
      const teamCode = requireParticipantTeam(socket);
      recordPass(socket.data.roomId, teamCode);
      ackReply(ack, { ok: true });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('nominations:submit', (payload = {}, ack) => {
    try {
      requireRoom(socket);
      const teamCode = socket.data.role === 'host' ? String(payload.teamCode || '').toUpperCase() : requireParticipantTeam(socket);
      submitNominations(socket.data.roomId, teamCode, payload.playerIds);
      ackReply(ack, { ok: true });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('xi:submit', (payload = {}, ack) => {
    try {
      requireRoom(socket);
      const teamCode = socket.data.role === 'host' ? String(payload.teamCode || '').toUpperCase() : requireParticipantTeam(socket);
      submitLineup(socket.data.roomId, teamCode, payload.starters, payload.impact, socket.data.role === 'host');
      ackReply(ack, { ok: true });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('host:control', (payload = {}, ack) => {
    try {
      requireHost(socket);
      hostControl(socket.data.roomId, payload);
      ackReply(ack, { ok: true });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('host:regenerate_code', (payload = {}, ack) => {
    try {
      requireHost(socket);
      const accessCode = regenerateParticipantCode(socket.data.roomId, payload.participantId);
      ackReply(ack, { ok: true, accessCode });
      emitRoom(socket.data.roomId);
    } catch (error) { fail(ack, error); }
  });

  socket.on('disconnect', () => {
    const roomId = socket.data.roomId;
    const participantId = socket.data.participantId;
    if (participantId && participantSockets.get(participantId) === socket.id) {
      participantSockets.delete(participantId);
      markParticipantConnected(participantId, false);
    }
    if (roomId) setTimeout(() => emitRoom(roomId), 100);
  });
});

setInterval(() => processDueTimers(io), 200).unref();
const port = Number(process.env.PORT || 4000);
server.listen(port, '0.0.0.0', () => console.log(`IPL 2027 mock auction listening on http://0.0.0.0:${port}`));

function shutdown() {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
