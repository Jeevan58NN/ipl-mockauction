import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { hashCode, makeCode, id, safeEqualHash } from './security.js';
import { MAX_SQUAD, MAX_OVERSEAS, MIN_SLOT_RESERVE, BID_SECONDS, nextBidAmount, bidProblem } from './rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
export const players = JSON.parse(fs.readFileSync(path.join(root, 'data/auction-players.json'), 'utf8'));
const retained = JSON.parse(fs.readFileSync(path.join(root, 'data/retained-teams.json'), 'utf8'));
const teamMeta = JSON.parse(fs.readFileSync(path.join(root, 'data/teams.json'), 'utf8'));
const TEAM_CODES = teamMeta.map((t) => t.code);

const playerById = new Map(players.map((p) => [p.id, p]));
const shuffle = (arr) => {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const nowIso = () => new Date().toISOString();

function retainedRoster(code) {
  return (retained[code]?.players || []).map((p, i) => ({
    id: `ret-${code}-${i + 1}`,
    name: p.name,
    country: p.overseas ? 'Overseas' : 'India',
    overseas: Boolean(p.overseas),
    specialism: 'Retained',
    battingHand: '',
    bowlingStyle: '',
    price: p.salary,
    retained: true,
    category: 'Retained'
  }));
}

export function initialState() {
  const teams = {};
  for (const meta of teamMeta) {
    const roster = retainedRoster(meta.code);
    teams[meta.code] = {
      ...meta,
      purse: retained[meta.code].purse,
      initialPurse: retained[meta.code].purse,
      roster
    };
  }
  const setQueues = {};
  for (let setNo = 1; setNo <= 39; setNo++) {
    setQueues[setNo] = shuffle(players.filter((p) => p.setNo === setNo).map((p) => p.id));
  }
  return {
    teams,
    phase: 'lobby',
    paused: false,
    currentSet: 1,
    setCursor: 0,
    setQueues,
    setStatuses: {},
    currentLot: null,
    resultNotice: null,
    soldIds: [],
    unsoldIds: [],
    skippedIds: [],
    sales: [],
    history: [],
    nominationRound: 0,
    nominations: {},
    unsoldQueue: [],
    unsoldCursor: 0,
    xiDeadlineAt: null,
    lineups: {},
    lastNotice: 'The room is ready. Teams can join and claim a franchise.'
  };
}

function parseState(row) {
  return row ? JSON.parse(row.state_json) : null;
}

export function findRoomByCode(code) {
  return db.prepare('SELECT * FROM rooms WHERE code = ?').get(String(code || '').trim().toUpperCase());
}

export function createRoom(name = 'IPL 2027 Mini Auction') {
  const roomId = id();
  let code = makeCode(4);
  while (db.prepare('SELECT id FROM rooms WHERE code = ?').get(code)) code = makeCode(4);
  const hostAccessCode = makeCode(12);
  const state = initialState();
  const stamp = nowIso();
  db.prepare(`INSERT INTO rooms (id, code, name, host_secret_hash, state_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(roomId, code, name, hashCode(hostAccessCode), JSON.stringify(state), stamp, stamp);
  return { roomId, roomCode: code, hostAccessCode };
}

function writeState(roomId, state) {
  db.prepare('UPDATE rooms SET state_json = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(state), nowIso(), roomId);
}

function transact(roomId, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
    if (!row) throw new Error('Auction room not found.');
    const state = parseState(row);
    const result = fn(state, row);
    writeState(roomId, state);
    db.exec('COMMIT;');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK;'); } catch {}
    throw error;
  }
}

export function getParticipants(roomId) {
  return db.prepare(`SELECT id, display_name AS displayName, team_code AS teamCode,
    is_connected AS isConnected, last_seen_at AS lastSeenAt FROM participants WHERE room_id = ? ORDER BY created_at`)
    .all(roomId).map((p) => ({ ...p, isConnected: Boolean(p.isConnected) }));
}

function teamStats(team) {
  const count = team.roster.length;
  const overseas = team.roster.filter((p) => p.overseas).length;
  return {
    ...team,
    playerCount: count,
    overseasCount: overseas,
    slotsRemaining: Math.max(0, MAX_SQUAD - count),
    overseasSlotsRemaining: Math.max(0, MAX_OVERSEAS - overseas),
    minReserve: Math.max(0, MAX_SQUAD - count) * MIN_SLOT_RESERVE,
    maxNextBid: team.purse - Math.max(0, MAX_SQUAD - count - 1) * MIN_SLOT_RESERVE
  };
}

export function snapshot(roomId) {
  const row = db.prepare('SELECT id, code, name, state_json, created_at FROM rooms WHERE id = ?').get(roomId);
  if (!row) return null;
  const state = JSON.parse(row.state_json);
  const teams = {};
  for (const code of TEAM_CODES) teams[code] = teamStats(state.teams[code]);
  return {
    roomId: row.id,
    roomCode: row.code,
    roomName: row.name,
    createdAt: row.created_at,
    serverNow: Date.now(),
    phase: state.phase,
    paused: state.paused,
    currentSet: state.currentSet,
    setCursor: state.setCursor,
    setQueues: state.setQueues,
    currentLot: state.currentLot,
    resultNotice: state.resultNotice || null,
    setStatuses: state.setStatuses,
    soldIds: state.soldIds,
    unsoldIds: state.unsoldIds,
    skippedIds: state.skippedIds,
    sales: state.sales,
    history: state.history.slice(-70).reverse(),
    nominationRound: state.nominationRound,
    nominations: state.nominations,
    nominationCounts: Object.fromEntries(Object.entries(state.nominations).map(([k, v]) => [k, v.length])),
    unsoldQueue: state.unsoldQueue,
    xiDeadlineAt: state.xiDeadlineAt,
    lineups: state.lineups,
    teams,
    participants: getParticipants(roomId),
    lastNotice: state.lastNotice,
    totals: {
      playerPool: players.length,
      sold: state.soldIds.length,
      unsold: state.unsoldIds.length,
      retained: TEAM_CODES.reduce((n, c) => n + teams[c].roster.filter((p) => p.retained).length, 0),
      completedTeams: TEAM_CODES.filter((c) => teams[c].playerCount >= MAX_SQUAD).length
    }
  };
}

function pushHistory(state, item) {
  state.history.push({ id: id(), at: Date.now(), ...item });
  if (state.history.length > 160) state.history.splice(0, state.history.length - 160);
}
function allTeamsFull(state) {
  return TEAM_CODES.every((code) => state.teams[code].roster.length >= MAX_SQUAD);
}
function needsPlayers(state) {
  return TEAM_CODES.filter((code) => state.teams[code].roster.length < MAX_SQUAD);
}
function findPlayer(pid) { return playerById.get(pid); }
function addUnsold(state, pid) {
  if (!state.soldIds.includes(pid) && !state.unsoldIds.includes(pid)) state.unsoldIds.push(pid);
}
function startLot(state, pid, isUnsold = false) {
  const player = findPlayer(pid);
  if (!player) return;
  state.currentLot = {
    playerId: pid,
    basePrice: player.basePrice,
    currentBid: player.basePrice,
    highestBidder: null,
    deadlineAt: Date.now() + BID_SECONDS * 1000,
    isUnsold,
    setNo: isUnsold ? null : player.setNo
  };
  state.lastNotice = `${player.name} is now up for bidding.`;
}

function startPlayingXI(state) {
  state.phase = 'playing_xi';
  state.paused = false;
  state.currentLot = null;
  state.xiDeadlineAt = Date.now() + 10 * 60 * 1000;
  state.lastNotice = 'All squads are complete. Select 11 starters and 2 Impact Players.';
  pushHistory(state, { type: 'phase', text: 'All teams completed 25-player squads. Playing XI selection is open.' });
}

function finalizeSale(state, teamCode, amount, by = 'auction') {
  const lot = state.currentLot;
  if (!lot) throw new Error('There is no active player to sell.');
  const player = findPlayer(lot.playerId);
  const team = state.teams[teamCode];
  if (!team || !player) throw new Error('Team or player could not be found.');
  const problem = bidProblem(team, player, amount, { ...lot, highestBidder: null });
  if (problem && by !== 'host-override') throw new Error(problem);
  if (!state.soldIds.includes(player.id)) state.soldIds.push(player.id);
  state.unsoldIds = state.unsoldIds.filter((id) => id !== player.id);
  team.purse -= amount;
  team.roster.push({
    ...player,
    price: amount,
    retained: false,
    purchasedBy: teamCode,
    category: 'Auction purchase'
  });
  state.sales.push({ playerId: player.id, playerName: player.name, teamCode, amount, overseas: player.overseas, at: Date.now(), by });
  pushHistory(state, { type: 'sold', playerId: player.id, playerName: player.name, teamCode, amount, text: `${player.name} sold to ${teamCode} for ₹${amount}L.` });
  state.lastNotice = `${player.name} sold to ${teamCode} for ₹${amount} lakh.`;
  if (lot.isUnsold) state.unsoldCursor += 1;
  else state.setCursor += 1;
  announceLotResult(state, {
    kind: 'sold',
    playerId: player.id,
    playerName: player.name,
    teamCode,
    amount,
    setNo: lot.setNo,
    isUnsoldRound: Boolean(lot.isUnsold)
  });
}

function finishUnsoldRound(state) {
  state.currentLot = null;
  state.unsoldQueue = [];
  state.unsoldCursor = 0;
  if (allTeamsFull(state)) return startPlayingXI(state);
  state.nominations = {};
  if (state.unsoldIds.length) {
    state.phase = 'unsold_nominations';
    state.lastNotice = 'Nominate up to 5 players each for the next unsold round.';
  } else {
    state.phase = 'needs_host';
    state.lastNotice = 'No unsold players remain. The host can add a replacement player or adjust a squad.';
  }
}

function advanceUnsold(state) {
  if (state.unsoldCursor >= state.unsoldQueue.length) return finishUnsoldRound(state);
  const pid = state.unsoldQueue[state.unsoldCursor];
  startLot(state, pid, true);
}

function advanceMainAuction(state) {
  if (state.currentSet > 39) {
    state.phase = 'waiting_unsold';
    state.currentLot = null;
    state.lastNotice = 'All 39 sets are complete or skipped. The host can open unsold nominations.';
    return;
  }

  if (state.setStatuses[state.currentSet] === 'skipped') {
    state.phase = 'set_break';
    state.currentLot = null;
    state.lastNotice = `Set ${state.currentSet} was skipped. The host can start the next available set.`;
    return;
  }

  state.setStatuses[state.currentSet] = 'in_progress';
  const queue = state.setQueues[state.currentSet] || [];
  while (state.setCursor < queue.length && (state.soldIds.includes(queue[state.setCursor]) || state.skippedIds.includes(queue[state.setCursor]))) {
    state.setCursor += 1;
  }

  if (state.setCursor < queue.length) {
    state.phase = 'auction';
    startLot(state, queue[state.setCursor], false);
    return;
  }

  const completedSet = state.currentSet;
  state.setStatuses[completedSet] = 'completed';
  state.currentSet += 1;
  state.setCursor = 0;
  state.currentLot = null;
  while (state.currentSet <= 39 && state.setStatuses[state.currentSet] === 'skipped') state.currentSet += 1;

  if (state.currentSet > 39) {
    state.phase = 'waiting_unsold';
    state.lastNotice = 'All 39 sets are complete or skipped. The host can open unsold nominations.';
  } else {
    state.phase = 'set_break';
    state.lastNotice = `Set ${completedSet} is complete. The host must start Set ${state.currentSet}.`;
    pushHistory(state, { type: 'set', setNo: completedSet, text: `Set ${completedSet} completed. Waiting for the host to start Set ${state.currentSet}.` });
  }
}

function announceLotResult(state, result) {
  state.currentLot = null;
  state.resultNotice = {
    ...result,
    announcedAt: Date.now(),
    deadlineAt: Date.now() + 1000
  };
}

function continueAfterResult(state) {
  const result = state.resultNotice;
  if (!result) return;
  state.resultNotice = null;

  if (allTeamsFull(state)) return startPlayingXI(state);

  if (result.isUnsoldRound) {
    advanceUnsold(state);
    return;
  }

  advanceMainAuction(state);
}

function finishCurrentLot(state) {
  if (!state.currentLot) return;
  const lot = state.currentLot;
  const player = findPlayer(lot.playerId);

  if (lot.highestBidder) {
    try {
      finalizeSale(state, lot.highestBidder, lot.currentBid, 'auction');
    } catch (err) {
      addUnsold(state, lot.playerId);
      if (lot.isUnsold) state.unsoldCursor += 1;
      else state.setCursor += 1;
      pushHistory(state, { type: 'unsold', playerId: lot.playerId, playerName: player?.name || 'Unknown player', text: `${player?.name || 'Player'} went unsold because the sale could not be completed.` });
      state.lastNotice = `The sale could not be completed: ${err.message}. ${player?.name || 'Player'} is now unsold.`;
      announceLotResult(state, {
        kind: 'unsold', playerId: lot.playerId, playerName: player?.name || 'Unknown player',
        setNo: lot.setNo, isUnsoldRound: Boolean(lot.isUnsold)
      });
    }
  } else {
    addUnsold(state, lot.playerId);
    pushHistory(state, { type: 'unsold', playerId: lot.playerId, playerName: player?.name || 'Unknown player', text: `${player?.name || 'Player'} went unsold.` });
    state.lastNotice = `${player?.name || 'Player'} went unsold.`;
    if (lot.isUnsold) state.unsoldCursor += 1;
    else state.setCursor += 1;
    announceLotResult(state, {
      kind: 'unsold', playerId: lot.playerId, playerName: player?.name || 'Unknown player',
      setNo: lot.setNo, isUnsoldRound: Boolean(lot.isUnsold)
    });
  }
}

export function createRoomParticipant(roomId, displayName) {
  const participantId = id();
  const accessCode = makeCode(10);
  const stamp = nowIso();
  db.prepare(`INSERT INTO participants (id, room_id, display_name, team_code, access_hash, is_connected, last_seen_at, created_at)
    VALUES (?, ?, ?, NULL, ?, 0, ?, ?)`)
    .run(participantId, roomId, String(displayName || 'Guest').trim().slice(0, 30) || 'Guest', hashCode(accessCode), stamp, stamp);
  return { participantId, accessCode };
}

export function authenticate({ roomCode, accessCode, hostAccessCode, displayName }) {
  const room = findRoomByCode(roomCode);
  if (!room) throw new Error('Room code not found. Check the code and try again.');
  if (hostAccessCode && safeEqualHash(hostAccessCode, room.host_secret_hash)) {
    return { roomId: room.id, role: 'host', participantId: null, teamCode: null, displayName: 'Host' };
  }
  if (hostAccessCode) throw new Error('Host access code is incorrect.');
  if (accessCode) {
    const participant = db.prepare('SELECT * FROM participants WHERE room_id = ? AND access_hash = ?').get(room.id, hashCode(accessCode));
    if (!participant) throw new Error('Personal access code is invalid for this room.');
    return { roomId: room.id, role: 'participant', participantId: participant.id, teamCode: participant.team_code, displayName: participant.display_name };
  }
  const created = createRoomParticipant(room.id, displayName);
  return { roomId: room.id, role: 'participant', participantId: created.participantId, teamCode: null, displayName: String(displayName || 'Guest').trim().slice(0, 30) || 'Guest', accessCode: created.accessCode };
}

export function markParticipantConnected(participantId, connected) {
  if (!participantId) return;
  db.prepare('UPDATE participants SET is_connected = ?, last_seen_at = ? WHERE id = ?')
    .run(connected ? 1 : 0, nowIso(), participantId);
}

export function claimTeam(roomId, participantId, teamCode) {
  return transact(roomId, (state) => {
    const code = String(teamCode || '').toUpperCase();
    if (!TEAM_CODES.includes(code)) throw new Error('Choose a valid franchise.');
    const participant = db.prepare('SELECT * FROM participants WHERE id = ? AND room_id = ?').get(participantId, roomId);
    if (!participant) throw new Error('Participant session not found. Rejoin using your personal code.');
    if (participant.team_code) throw new Error(`You have already claimed ${participant.team_code}.`);
    const occupied = db.prepare('SELECT id FROM participants WHERE room_id = ? AND team_code = ?').get(roomId, code);
    if (occupied) throw new Error(`${code} has already been claimed by another participant.`);
    db.prepare('UPDATE participants SET team_code = ?, last_seen_at = ? WHERE id = ?').run(code, nowIso(), participantId);
    state.lastNotice = `${participant.display_name} claimed ${code}.`;
    pushHistory(state, { type: 'team', teamCode: code, text: `${participant.display_name} claimed ${code}.` });
    return { teamCode: code };
  });
}

export function placeBid(roomId, teamCode, byHost = false) {
  return transact(roomId, (state) => {
    if (state.phase !== 'auction' && state.phase !== 'unsold_auction') throw new Error('Bidding is not open right now.');
    if (state.paused) throw new Error('The auction is paused.');
    const lot = state.currentLot;
    if (!lot) throw new Error('There is no active player.');
    const team = state.teams[teamCode];
    const player = findPlayer(lot.playerId);
    const amount = nextBidAmount(lot);
    const problem = bidProblem(team, player, amount, lot);
    if (problem) throw new Error(problem);
    lot.currentBid = amount;
    lot.highestBidder = teamCode;
    lot.deadlineAt = Date.now() + BID_SECONDS * 1000;
    pushHistory(state, { type: 'bid', playerId: player.id, playerName: player.name, teamCode, amount, text: `${teamCode} bid ₹${amount}L for ${player.name}${byHost ? ' (host)' : ''}.` });
    state.lastNotice = `${teamCode} is currently highest at ₹${amount} lakh.`;
    return { amount, teamCode };
  });
}

export function recordPass(roomId, teamCode) {
  return transact(roomId, (state) => {
    if (!state.currentLot || !teamCode) return;
    pushHistory(state, { type: 'pass', playerId: state.currentLot.playerId, teamCode, text: `${teamCode} passed on the current player.` });
  });
}

export function hostControl(roomId, action) {
  return transact(roomId, (state) => {
    const kind = action?.type;
    if (!kind) throw new Error('Missing host action.');
    if (kind === 'start_auction') {
      if (state.phase !== 'lobby') throw new Error('The auction has already started.');
      state.phase = 'auction'; state.currentSet = 1; state.setCursor = 0; state.paused = false;
      state.resultNotice = null;
      while (state.currentSet <= 39 && state.setStatuses[state.currentSet] === 'skipped') state.currentSet += 1;
      state.lastNotice = `Auction started. Set ${state.currentSet} is live.`;
      advanceMainAuction(state);
    } else if (kind === 'start_next_set') {
      if (state.phase !== 'set_break') throw new Error('The next set can only be started during the set break.');
      while (state.currentSet <= 39 && state.setStatuses[state.currentSet] === 'skipped') state.currentSet += 1;
      if (state.currentSet > 39) {
        state.phase = 'waiting_unsold';
        state.lastNotice = 'All 39 sets are complete or skipped. The host can open unsold nominations.';
      } else {
        state.phase = 'auction';
        state.paused = false;
        state.lastNotice = `Host started Set ${state.currentSet}.`;
        pushHistory(state, { type: 'set', setNo: state.currentSet, text: `Host started Set ${state.currentSet}.` });
        advanceMainAuction(state);
      }
    } else if (kind === 'pause') {
      if (!['auction','unsold_auction'].includes(state.phase) || state.paused || !state.currentLot || state.resultNotice) throw new Error('Auction cannot be paused during a result announcement or when no player is live.');
      state.paused = true;
      if (state.currentLot?.deadlineAt) {
        state.currentLot.pausedRemainingMs = Math.max(0, state.currentLot.deadlineAt - Date.now());
        state.currentLot.deadlineAt = null;
      }
      state.lastNotice = 'Auction paused by host.';
    } else if (kind === 'resume') {
      if (!state.paused) throw new Error('Auction is not paused.');
      state.paused = false;
      if (state.currentLot) state.currentLot.deadlineAt = Date.now() + (state.currentLot.pausedRemainingMs ?? BID_SECONDS * 1000);
      state.lastNotice = 'Auction resumed.';
    } else if (kind === 'skip_set') {
      if (!['lobby','auction','set_break'].includes(state.phase)) throw new Error('Sets can only be skipped before or between main auction sets.');
      if (state.resultNotice) throw new Error('Wait until the SOLD / UNSOLD announcement finishes before skipping a set.');
      const target = Number(action.setNo || state.currentSet);
      if (!Number.isInteger(target) || target < 1 || target > 39) throw new Error('Set number must be between 1 and 39.');
      if (state.setStatuses[target] === 'completed' || state.setStatuses[target] === 'skipped' || target < state.currentSet) throw new Error(`Set ${target} is already complete.`);
      const queue = state.setQueues[target] || [];
      const from = target === state.currentSet && state.phase === 'auction' ? state.setCursor : 0;
      for (const pid of queue.slice(from)) { addUnsold(state, pid); if (!state.skippedIds.includes(pid)) state.skippedIds.push(pid); }
      state.setStatuses[target] = 'skipped';
      pushHistory(state, { type: 'skip', setNo: target, text: `Host skipped Set ${target}; remaining players were moved to the unsold pool.` });
      if (target === state.currentSet && state.phase !== 'lobby') {
        state.currentLot = null;
        state.currentSet = target + 1;
        state.setCursor = 0;
        while (state.currentSet <= 39 && state.setStatuses[state.currentSet] === 'skipped') state.currentSet += 1;
        if (state.currentSet > 39) {
          state.phase = 'waiting_unsold';
          state.lastNotice = 'All 39 sets are complete or skipped. The host can open unsold nominations.';
        } else {
          state.phase = 'set_break';
          state.lastNotice = `Set ${target} skipped. Host can start Set ${state.currentSet}.`;
        }
      } else {
        state.lastNotice = `Set ${target} skipped. Its remaining players were added to the unsold pool.`;
      }
    } else if (kind === 'end_auction') {
      state.phase = 'results'; state.paused = false; state.currentLot = null; state.resultNotice = null; state.xiDeadlineAt = null;
      state.lastNotice = 'Host ended the auction. Current squads and submissions are available below.';
      pushHistory(state, { type: 'phase', text: 'Host ended the auction.' });
    } else if (kind === 'open_unsold') {
      if (!['waiting_unsold','needs_host'].includes(state.phase)) throw new Error('Unsold nominations are not available yet.');
      state.phase = 'unsold_nominations'; state.nominations = {}; state.nominationRound += 1;
      state.lastNotice = 'Unsold nominations are open. Each team can nominate up to 5 players.';
    } else if (kind === 'start_unsold_round') {
      if (state.phase !== 'unsold_nominations') throw new Error('Unsold nominations are not open.');
      const nominees = [...new Set(Object.values(state.nominations).flat())].filter((pid) => state.unsoldIds.includes(pid));
      if (!nominees.length) throw new Error('No players have been nominated yet.');
      state.unsoldQueue = shuffle(nominees);
      state.unsoldCursor = 0;
      state.phase = 'unsold_auction';
      state.lastNotice = `Unsold round ${state.nominationRound} started with ${state.unsoldQueue.length} nominated players.`;
      advanceUnsold(state);
    } else if (kind === 'adjust_purse') {
      const team = state.teams[action.teamCode];
      const purse = Number(action.purse);
      if (!team || !Number.isFinite(purse) || purse < 0 || purse > 999999) throw new Error('Enter a valid non-negative purse in lakhs.');
      const before = team.purse; team.purse = Math.round(purse);
      pushHistory(state, { type: 'admin', teamCode: action.teamCode, text: `Host adjusted ${action.teamCode} purse from ₹${before}L to ₹${team.purse}L.` });
      state.lastNotice = `${action.teamCode} purse updated.`;
    } else if (kind === 'add_custom_player') {
      const team = state.teams[action.teamCode];
      const name = String(action.name || '').trim();
      const price = Number(action.price || 0);
      const overseas = Boolean(action.overseas);
      if (!team || !name || !Number.isFinite(price) || price < 0) throw new Error('Enter a team, player name and valid amount.');
      team.roster.push({ id: `host-${id()}`, name: name.slice(0, 70), country: overseas ? 'Overseas' : 'India', overseas, specialism: action.specialism || 'Host addition', battingHand: '', bowlingStyle: '', price: Math.round(price), retained: false, hostAdded: true, category: 'Host addition' });
      team.purse -= Math.round(price);
      state.lastNotice = `Host added ${name} to ${action.teamCode}.`;
      pushHistory(state, { type: 'admin', teamCode: action.teamCode, text: `Host added ${name} to ${action.teamCode} for ₹${Math.round(price)}L.` });
      if (allTeamsFull(state)) startPlayingXI(state);
    } else if (kind === 'remove_player') {
      const team = state.teams[action.teamCode];
      const index = team?.roster.findIndex((p) => p.id === action.playerId) ?? -1;
      if (!team || index < 0) throw new Error('That player is not in the selected squad.');
      const [removed] = team.roster.splice(index, 1);
      if (!removed.retained && removed.price) team.purse += removed.price;
      if (!removed.retained && playerById.has(removed.id)) addUnsold(state, removed.id);
      state.lastNotice = `Host removed ${removed.name} from ${action.teamCode}.`;
      pushHistory(state, { type: 'admin', teamCode: action.teamCode, text: `Host removed ${removed.name} from ${action.teamCode}.` });
    } else if (kind === 'transfer_player') {
      const from = state.teams[action.fromTeam]; const to = state.teams[action.toTeam];
      const index = from?.roster.findIndex((p) => p.id === action.playerId) ?? -1;
      if (!from || !to || from === to || index < 0) throw new Error('Select a valid player and two different teams.');
      if (to.roster.length >= MAX_SQUAD) throw new Error(`${action.toTeam} already has 25 players.`);
      const [p] = from.roster.splice(index, 1); to.roster.push(p);
      state.lastNotice = `Host transferred ${p.name} from ${action.fromTeam} to ${action.toTeam}.`;
      pushHistory(state, { type: 'admin', text: `Host transferred ${p.name} from ${action.fromTeam} to ${action.toTeam}.` });
    } else if (kind === 'force_sale') {
      const team = state.teams[action.teamCode];
      const amount = Math.round(Number(action.amount));
      if (!team || !state.currentLot || !Number.isFinite(amount) || amount < 0) throw new Error('Choose a team and enter a valid sale amount.');
      finalizeSale(state, action.teamCode, amount, 'host-override');
      state.lastNotice = `Host awarded the player to ${action.teamCode} for ₹${amount}L.`;
    } else if (kind === 'assign_team') {
      const participant = db.prepare('SELECT * FROM participants WHERE room_id = ? AND id = ?').get(roomId, action.participantId);
      const code = String(action.teamCode || '').toUpperCase();
      if (!participant || !TEAM_CODES.includes(code)) throw new Error('Choose a valid participant and team.');
      if (db.prepare('SELECT id FROM participants WHERE room_id = ? AND team_code = ? AND id <> ?').get(roomId, code, participant.id)) throw new Error(`${code} is already claimed.`);
      db.prepare('UPDATE participants SET team_code = ? WHERE id = ?').run(code, participant.id);
      state.lastNotice = `Host assigned ${participant.display_name} to ${code}.`;
      pushHistory(state, { type: 'admin', text: `Host assigned ${participant.display_name} to ${code}.` });
    } else if (kind === 'set_lineup') {
      submitLineupInternal(state, action.teamCode, action.starters, action.impact, true);
    } else if (kind === 'force_bid') {
      if (!['auction','unsold_auction'].includes(state.phase) || state.paused) throw new Error('Bidding is not open right now.');
      const teamCode = String(action.teamCode || '').toUpperCase();
      const lot = state.currentLot;
      if (!lot) throw new Error('There is no active player.');
      const team = state.teams[teamCode]; const player = findPlayer(lot.playerId); const amount = nextBidAmount(lot);
      const problem = bidProblem(team, player, amount, lot);
      if (problem) throw new Error(problem);
      lot.currentBid = amount; lot.highestBidder = teamCode; lot.deadlineAt = Date.now() + BID_SECONDS * 1000;
      pushHistory(state, { type: 'bid', playerId: player.id, playerName: player.name, teamCode, amount, text: `Host bid for ${teamCode}: ₹${amount}L on ${player.name}.` });
      state.lastNotice = `Host placed a ₹${amount}L bid for ${teamCode}.`;
    } else {
      throw new Error('Unknown host control action.');
    }
  });
}

function submitLineupInternal(state, teamCode, starters, impact, byHost = false) {
  const team = state.teams[teamCode];
  if (!team) throw new Error('Team not found.');
  if (state.phase !== 'playing_xi' && state.phase !== 'results') throw new Error('Playing XI selection is not open.');
  if (!Array.isArray(starters) || !Array.isArray(impact) || starters.length !== 11 || impact.length !== 2) throw new Error('Select exactly 11 starters and 2 Impact Players.');
  const ids = [...starters, ...impact];
  if (new Set(ids).size !== 13) throw new Error('Choose 13 different players.');
  const rosterMap = new Map(team.roster.map((p) => [p.id, p]));
  if (ids.some((pid) => !rosterMap.has(pid))) throw new Error('Every selection must belong to your team.');
  const overseas = ids.filter((pid) => rosterMap.get(pid).overseas).length;
  if (overseas > 4) throw new Error('Maximum 4 overseas players are allowed across the 13 selections.');
  state.lineups[teamCode] = { starters, impact, submittedAt: Date.now(), submittedByHost: byHost };
  state.lastNotice = `${teamCode} submitted its playing combination.`;
  pushHistory(state, { type: 'lineup', teamCode, text: `${teamCode} submitted its 11 starters and 2 Impact Players.` });
  if (TEAM_CODES.every((code) => state.lineups[code])) {
    state.phase = 'results';
    state.lastNotice = 'All 10 teams submitted. Final squads and playing combinations are ready.';
    pushHistory(state, { type: 'phase', text: 'All teams submitted their playing combinations. Auction complete.' });
  }
}

export function submitLineup(roomId, teamCode, starters, impact, byHost = false) {
  return transact(roomId, (state) => submitLineupInternal(state, teamCode, starters, impact, byHost));
}

export function submitNominations(roomId, teamCode, playerIds) {
  return transact(roomId, (state) => {
    if (state.phase !== 'unsold_nominations') throw new Error('Unsold nominations are not open.');
    const team = state.teams[teamCode];
    if (!team) throw new Error('Team not found.');
    if (team.roster.length >= MAX_SQUAD) throw new Error('Your squad is already full.');
    const picks = [...new Set(Array.isArray(playerIds) ? playerIds : [])];
    if (picks.length > 5) throw new Error('You can nominate up to 5 players.');
    if (picks.some((pid) => !state.unsoldIds.includes(pid))) throw new Error('One or more selected players are not in the unsold pool.');
    state.nominations[teamCode] = picks;
    state.lastNotice = `${teamCode} submitted ${picks.length} unsold nomination(s).`;
    pushHistory(state, { type: 'nomination', teamCode, text: `${teamCode} nominated ${picks.length} unsold player(s).` });
    const needy = needsPlayers(state);
    if (needy.every((code) => Array.isArray(state.nominations[code]))) {
      const nominees = [...new Set(Object.values(state.nominations).flat())].filter((pid) => state.unsoldIds.includes(pid));
      if (nominees.length) {
        state.unsoldQueue = shuffle(nominees); state.unsoldCursor = 0; state.phase = 'unsold_auction';
        state.lastNotice = `Unsold re-auction round ${state.nominationRound} started.`;
        advanceUnsold(state);
      }
    }
  });
}

export function regenerateParticipantCode(roomId, participantId) {
  const accessCode = makeCode(10);
  const res = db.prepare('UPDATE participants SET access_hash = ?, last_seen_at = ? WHERE room_id = ? AND id = ?')
    .run(hashCode(accessCode), nowIso(), roomId, participantId);
  if (!res.changes) throw new Error('Participant not found.');
  return accessCode;
}

export function processDueTimers(io) {
  const rooms = db.prepare('SELECT id, state_json FROM rooms').all();
  for (const row of rooms) {
    const state = JSON.parse(row.state_json);
    if (state.paused) continue;
    if (state.resultNotice?.deadlineAt && state.resultNotice.deadlineAt <= Date.now()) {
      try {
        transact(row.id, (fresh) => continueAfterResult(fresh));
        io.to(`room:${row.id}`).emit('room:state', snapshot(row.id));
      } catch (err) {
        console.error('Result transition failed for room', row.id, err);
      }
    } else if (state.phase === 'auction' || state.phase === 'unsold_auction') {
      if (state.currentLot?.deadlineAt && state.currentLot.deadlineAt <= Date.now()) {
        try {
          transact(row.id, (fresh) => finishCurrentLot(fresh));
          io.to(`room:${row.id}`).emit('room:state', snapshot(row.id));
        } catch (err) {
          console.error('Timer processing failed for room', row.id, err);
        }
      }
    } else if (state.phase === 'playing_xi' && state.xiDeadlineAt && state.xiDeadlineAt <= Date.now()) {
      try {
        transact(row.id, (fresh) => {
          fresh.phase = 'results';
          fresh.lastNotice = 'The playing XI deadline expired. Submitted team selections are now visible.';
          pushHistory(fresh, { type: 'phase', text: 'Playing XI selection deadline expired.' });
        });
        io.to(`room:${row.id}`).emit('room:state', snapshot(row.id));
      } catch (err) { console.error('Lineup timer failed', err); }
    }
  }
}

export function getTeamCodes() { return TEAM_CODES; }
export function getPlayerPool() { return players; }
export function getTeamMetadata() { return teamMeta; }
export function getPlayerById(pid) { return findPlayer(pid); }
export function roomIdByCode(code) { return findRoomByCode(code)?.id || null; }
