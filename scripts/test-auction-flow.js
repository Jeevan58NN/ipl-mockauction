import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipl-auction-flow-'));
process.env.DB_PATH = path.join(tempDir, 'auction.sqlite');
let databaseRef;

try {
  const game = await import('../server/game.js');
  const { db } = await import('../server/db.js');
  databaseRef = db;
  const io = { to: () => ({ emit: () => {} }) };

  function forceState(roomId, mutate) {
    const row = db.prepare('SELECT state_json FROM rooms WHERE id = ?').get(roomId);
    const state = JSON.parse(row.state_json);
    mutate(state);
    db.prepare('UPDATE rooms SET state_json = ? WHERE id = ?').run(JSON.stringify(state), roomId);
  }

  // A host can start without waiting for all 10 franchises to be claimed.
  const soldRoom = game.createRoom('Sold-announcement flow test');
  game.hostControl(soldRoom.roomId, { type: 'start_auction' });
  let state = game.snapshot(soldRoom.roomId);
  assert.equal(state.phase, 'auction');
  assert.ok(state.currentLot);
  assert.ok(state.currentLot.deadlineAt - Date.now() <= 10000 && state.currentLot.deadlineAt - Date.now() >= 9800);

  const pid = state.currentLot.playerId;
  const player = game.getPlayerPool().find((p) => p.id === pid);
  const buyer = Object.values(state.teams).find((team) => {
    const overseasCount = team.roster.filter((p) => p.overseas).length;
    const slots = 25 - team.roster.length;
    return slots > 0 && team.purse - player.basePrice >= Math.max(0, slots - 1) * 30 && (!player.overseas || overseasCount < 8);
  });
  assert.ok(buyer, 'At least one franchise should be able to place the opening bid.');
  game.placeBid(soldRoom.roomId, buyer.code);
  forceState(soldRoom.roomId, (s) => {
    s.setQueues[s.currentSet] = [pid];
    s.currentLot.deadlineAt = Date.now() - 1;
  });
  game.processDueTimers(io);
  state = game.snapshot(soldRoom.roomId);
  assert.equal(state.resultNotice?.kind, 'sold');
  assert.equal(state.resultNotice?.teamCode, buyer.code);
  assert.equal(state.currentLot, null);
  assert.equal(state.phase, 'auction');
  assert.equal(state.resultNotice.deadlineAt - state.resultNotice.announcedAt, 1000, 'SOLD result remains visible for exactly one second.');
  assert.ok(state.resultNotice.deadlineAt > Date.now());

  forceState(soldRoom.roomId, (s) => { s.resultNotice.deadlineAt = Date.now() - 1; });
  game.processDueTimers(io);
  state = game.snapshot(soldRoom.roomId);
  assert.equal(state.phase, 'set_break', 'The auction must stop at the end of a set.');
  assert.equal(state.currentSet, 2);
  assert.equal(state.currentLot, null);
  game.hostControl(soldRoom.roomId, { type: 'start_next_set' });
  state = game.snapshot(soldRoom.roomId);
  assert.equal(state.phase, 'auction');
  assert.equal(state.currentSet, 2);
  assert.ok(state.currentLot, 'The next set starts only after host action.');

  // No-bid player receives an UNSOLD announcement before the next set break.
  const unsoldRoom = game.createRoom('Unsold-announcement flow test');
  game.hostControl(unsoldRoom.roomId, { type: 'start_auction' });
  state = game.snapshot(unsoldRoom.roomId);
  const unsoldPid = state.currentLot.playerId;
  forceState(unsoldRoom.roomId, (s) => {
    s.setQueues[s.currentSet] = [unsoldPid];
    s.currentLot.deadlineAt = Date.now() - 1;
  });
  game.processDueTimers(io);
  state = game.snapshot(unsoldRoom.roomId);
  assert.equal(state.resultNotice?.kind, 'unsold');
  assert.equal(state.currentLot, null);
  assert.ok(state.unsoldIds.includes(unsoldPid));
  assert.equal(state.resultNotice.deadlineAt - state.resultNotice.announcedAt, 1000, 'UNSOLD result remains visible for exactly one second.');
  forceState(unsoldRoom.roomId, (s) => { s.resultNotice.deadlineAt = Date.now() - 1; });
  game.processDueTimers(io);
  state = game.snapshot(unsoldRoom.roomId);
  assert.equal(state.phase, 'set_break');
  assert.equal(state.currentSet, 2);

  db.close();
  databaseRef = null;
  console.log('Auction flow tests passed: 10-second timer, SOLD / UNSOLD result hold, next-set host gate, and starting before all teams join.');
} finally {
  try { databaseRef?.close(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}
