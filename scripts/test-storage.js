import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipl-auction-test-'));
let databaseRef;
process.env.DB_PATH = path.join(tempDir, 'auction.sqlite');

try {
  const game = await import('../server/game.js');
  const { db } = await import('../server/db.js');
  databaseRef = db;
  const codes = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH'];

  const room = game.createRoom('Automated storage integration test');
  const host = game.authenticate({ roomCode: room.roomCode, hostAccessCode: room.hostAccessCode });
  assert.equal(host.role, 'host');

  let firstParticipant;
  for (const [index, teamCode] of codes.entries()) {
    const participant = game.authenticate({ roomCode: room.roomCode, displayName: `Test ${index + 1}` });
    if (index === 0) firstParticipant = participant;
    game.claimTeam(room.roomId, participant.participantId, teamCode);
  }

  assert.equal(game.getParticipants(room.roomId).length, 10);
  assert.throws(() => {
    const extra = game.authenticate({ roomCode: room.roomCode, displayName: 'Duplicate team test' });
    game.claimTeam(room.roomId, extra.participantId, 'CSK');
  }, /already been claimed/);

  let state = game.snapshot(room.roomId);
  assert.equal(state.teams.PBKS.playerCount, 18);
  assert.equal(state.teams.PBKS.overseasCount, 5);
  assert.equal(state.teams.PBKS.purse, 2560);

  game.hostControl(room.roomId, { type: 'start_auction' });
  state = game.snapshot(room.roomId);
  assert.equal(state.phase, 'auction');
  assert.ok(state.currentLot?.playerId);

  const bid = game.placeBid(room.roomId, 'CSK');
  assert.ok(bid.amount >= state.currentLot.basePrice);
  state = game.snapshot(room.roomId);
  assert.equal(state.currentLot.highestBidder, 'CSK');
  assert.ok(state.currentLot.deadlineAt - Date.now() <= 10000 && state.currentLot.deadlineAt - Date.now() >= 9800, 'Each player must receive a 10-second bid window after a valid bid.');

  const restored = game.authenticate({ roomCode: room.roomCode, accessCode: firstParticipant.accessCode });
  assert.equal(restored.participantId, firstParticipant.participantId);
  assert.equal(restored.teamCode, 'CSK');

  db.close();
  databaseRef = null;
  console.log('Storage integration passed: SQLite schema, room creation, team claims, duplicate protection, PBKS settings, host start, live bid, 10-second timer reset and access-code reconnect.');
} finally {
  try { databaseRef?.close(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}
