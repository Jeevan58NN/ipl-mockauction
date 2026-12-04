import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowDownUp, ArrowRight, BadgeCheck, Banknote, BarChart3, Check,
  CheckCircle2, ChevronDown, CircleDot, Clock3, Copy, Crown, Flag, Gavel,
  Globe2, Home, Info, LayoutDashboard, LogOut, Menu, Pause, Play, RefreshCw,
  Search, Shield, ShieldCheck, SkipForward, SlidersHorizontal, Sparkles,
  Square, Trophy, Users, Wallet, X, Zap
} from 'lucide-react';

const AuthContext = createContext(null);
const TEAM_META_FALLBACK = [];
const MAX_SQUAD = 25;
const MAX_OVERSEAS = 8;
const MIN_RESERVE = 30;
const LS_KEY = 'ipl2027-auction-session';

function useRoom() { return useContext(AuthContext); }
function money(value, compact = false) {
  const n = Number(value || 0);
  if (n >= 100) return `₹${(n / 100).toFixed(2)} Cr`;
  return `₹${n.toLocaleString('en-IN')} L`;
}
function number(value) { return Number(value || 0).toLocaleString('en-IN'); }
function nextBidFor(lot) {
  if (!lot) return 0;
  if (!lot.highestBidder) return lot.basePrice;
  const current = lot.currentBid;
  const inc = current < 200 ? 10 : current < 1000 ? 20 : current < 2000 ? 25 : 50;
  return current + inc;
}
function shortName(name = '') { return name.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase(); }
function timeLeft(lot, nowTick) {
  if (!lot?.deadlineAt) return 0;
  return Math.max(0, (lot.deadlineAt - Date.now()) / 1000);
}
function toastError(error) { return error?.message || String(error || 'Something went wrong.'); }

export default function App() {
  const [credentials, setCredentials] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; }
  });
  const [players, setPlayers] = useState([]);
  const [teamMeta, setTeamMeta] = useState(TEAM_META_FALLBACK);
  const [room, setRoom] = useState(null);
  const [auth, setAuth] = useState(null);
  const [socketState, setSocketState] = useState('disconnected');
  const [authLoading, setAuthLoading] = useState(Boolean(credentials));
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState(null);
  const socketRef = useRef(null);
  const toastTimer = useRef(null);
  const [nowTick, setNowTick] = useState(Date.now());

  useEffect(() => {
    fetch('/api/players').then((r) => r.ok ? r.json() : []).then(setPlayers).catch(() => setPlayers([]));
    fetch('/api/teams').then((r) => r.ok ? r.json() : []).then(setTeamMeta).catch(() => setTeamMeta([]));
    const t = setInterval(() => setNowTick(Date.now()), 150);
    return () => clearInterval(t);
  }, []);

  const notify = useCallback((message, type = 'info') => {
    setToast({ message, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    if (!credentials?.roomCode) {
      setRoom(null); setAuth(null); setAuthLoading(false); setSocketState('disconnected');
      return undefined;
    }
    setAuthLoading(true); setAuthError('');
    const socket = io(window.location.origin, { autoConnect: true, reconnection: true, reconnectionAttempts: Infinity, timeout: 12000 });
    socketRef.current = socket;
    const credentialsPayload = () => {
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { saved = {}; }
      return {
        roomCode: credentials.roomCode,
        displayName: credentials.displayName || 'Guest',
        accessCode: credentials.accessCode || saved.accessCode,
        hostAccessCode: credentials.hostAccessCode
      };
    };
    socket.on('connect', () => {
      setSocketState('connected');
      socket.emit('room:authenticate', credentialsPayload(), (reply) => {
        if (!reply?.ok) {
          setAuthError(reply?.error || 'Could not join the auction room.');
          setAuthLoading(false);
          return;
        }
        if (reply.accessCode) {
          const updated = { ...credentials, accessCode: reply.accessCode };
          localStorage.setItem(LS_KEY, JSON.stringify(updated));
          setCredentials(updated);
        }
        setAuth({ role: reply.role, participantId: reply.participantId, displayName: reply.displayName, teamCode: reply.teamCode });
        setRoom(reply.snapshot);
        setAuthLoading(false);
        setAuthError('');
      });
    });
    socket.on('room:state', (next) => setRoom(next));
    socket.on('disconnect', () => setSocketState('reconnecting'));
    socket.on('connect_error', (err) => {
      setSocketState('reconnecting');
      setAuthError(err?.message || 'Connection interrupted. Reconnecting…');
      setAuthLoading(false);
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [credentials?.roomCode, credentials?.hostAccessCode, credentials?.displayName]);

  const action = useCallback((event, payload = {}) => new Promise((resolve) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      const result = { ok: false, error: 'Not connected. Reconnecting to the room…' };
      notify(result.error, 'error'); resolve(result); return;
    }
    socket.emit(event, payload, (reply) => {
      if (!reply?.ok) notify(reply?.error || 'Action could not be completed.', 'error');
      resolve(reply || { ok: false, error: 'No response from server.' });
    });
  }), [notify]);

  const createRoom = async (name) => {
    const response = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Could not create room.');
    const next = { roomCode: body.roomCode, hostAccessCode: body.hostAccessCode, displayName: 'Host' };
    localStorage.setItem(LS_KEY, JSON.stringify(next)); setCredentials(next);
    return body;
  };
  const joinRoom = (roomCode, displayName, accessCode = '') => {
    const next = { roomCode: roomCode.trim().toUpperCase(), displayName: displayName.trim(), ...(accessCode.trim() ? { accessCode: accessCode.trim().toUpperCase() } : {}) };
    localStorage.setItem(LS_KEY, JSON.stringify(next)); setCredentials(next);
  };
  const leaveRoom = () => {
    localStorage.removeItem(LS_KEY); setCredentials(null); setRoom(null); setAuth(null); setAuthError('');
    notify('You left this device session. Your team and auction progress remain saved.');
  };

  const ctx = useMemo(() => ({
    credentials, players, teamMeta, room, auth, socketState, authLoading, authError,
    action, createRoom, joinRoom, leaveRoom, notify, nowTick, socketRef
  }), [credentials, players, teamMeta, room, auth, socketState, authLoading, authError, action, notify, nowTick]);

  return <AuthContext.Provider value={ctx}>
    {!credentials ? <Landing /> : authLoading && !auth ? <Connecting /> : authError && !room ? <AuthFailure /> : !room ? <Connecting /> : <RoomApp />}
    {toast && <div className={`toast ${toast.type}`}><span className="toast-dot" />{toast.message}</div>}
  </AuthContext.Provider>;
}

function Landing() {
  const { createRoom, joinRoom } = useRoom();
  const [mode, setMode] = useState('join');
  const [roomCode, setRoomCode] = useState('');
  const [name, setName] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [roomName, setRoomName] = useState('IPL 2027 Mini Auction');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const submitJoin = (e) => { e.preventDefault(); setError(''); if (!roomCode.trim() || !name.trim()) return setError('Enter your room code and display name.'); if (accessCode.trim() && accessCode.trim().length < 8) return setError('Personal access codes are at least 8 characters.'); joinRoom(roomCode, name, accessCode); };
  const submitCreate = async (e) => { e.preventDefault(); setLoading(true); setError(''); try { const r = await createRoom(roomName); setCreated(r); } catch (e2) { setError(e2.message); } finally { setLoading(false); } };
  return <div className="landing-shell">
    <div className="landing-noise" />
    <div className="landing-top"><BrandMark /><div className="landing-edition">TATA IPL <b>2027</b> <span>MOCK MINI AUCTION</span></div></div>
    <main className="landing-grid">
      <section className="landing-copy">
        <div className="eyebrow"><span className="live-pip" /> LIVE MULTIPLAYER AUCTION</div>
        <h1>Build your<br /><em>champion squad.</em></h1>
        <p>Ten franchises. One shared auction room. Real-time bidding, live purse tracking and a complete 2027 mini-auction experience.</p>
        <div className="landing-points">
          <div><Gavel size={17} /><span>10-second live bidding</span></div>
          <div><Wallet size={17} /><span>Live purse and squad limits</span></div>
          <div><Users size={17} /><span>10 teams, one connected room</span></div>
        </div>
        <div className="landing-statline"><div><strong>282</strong><span>AUCTION PLAYERS</span></div><div><strong>39</strong><span>PLAYER SETS</span></div><div><strong>10</strong><span>FRANCHISES</span></div></div>
      </section>
      <section className="access-card">
        <div className="access-card-head"><div className="access-icon"><ShieldCheck size={20} /></div><div><h2>Enter the auction</h2><p>Join an existing room or create a new one.</p></div></div>
        <div className="switch-tabs"><button className={mode === 'join' ? 'active' : ''} onClick={() => { setMode('join'); setError(''); }}>Join room</button><button className={mode === 'create' ? 'active' : ''} onClick={() => { setMode('create'); setError(''); }}>Host a room</button></div>
        {mode === 'join' ? <form onSubmit={submitJoin} className="access-form">
          <label>ROOM CODE</label><input value={roomCode} maxLength={8} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} placeholder="e.g. 7A2C9F4D" autoComplete="off" />
          <label>YOUR DISPLAY NAME</label><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" />
          <label>PERSONAL ACCESS CODE <span className="optional">OPTIONAL · FOR REJOINING</span></label><input value={accessCode} onChange={(e) => setAccessCode(e.target.value.toUpperCase())} placeholder="Enter saved code to reconnect" autoComplete="off" />
          <button className="primary-btn wide" type="submit">Join auction room <ArrowRight size={17} /></button>
          <p className="subtle-note"><Shield size={13} /> Your team and progress will be saved to your personal code.</p>
        </form> : <form onSubmit={submitCreate} className="access-form">
          <label>AUCTION ROOM NAME</label><input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={70} />
          <div className="host-note"><Crown size={17} /><span>As host, you'll control the auction, pause bidding, skip sets, manage squads and submit on behalf of any team.</span></div>
          <button className="primary-btn wide" type="submit" disabled={loading}>{loading ? 'Creating room…' : 'Create auction room'} <ArrowRight size={17} /></button>
          {created && <div className="created-room"><div><span>ROOM CODE</span><b>{created.roomCode}</b></div><div><span>HOST ACCESS KEY</span><b>{created.hostAccessCode}</b></div></div>}
        </form>}
        {error && <p className="form-error">{error}</p>}
      </section>
    </main>
    <div className="landing-foot"><span>PRIVATE MOCK AUCTION · IPL 2027</span><span>ALL VALUES IN ₹ LAKHS</span></div>
  </div>;
}

function BrandMark() { return <div className="brand-mark"><span className="brand-trophy">◆</span><span>IPL <b>2027</b></span></div>; }
function Connecting() { const { credentials, socketState, authError } = useRoom(); return <div className="loading-screen"><div className="spinner" /><h2>Connecting to auction room</h2><p>{authError || `Room ${credentials?.roomCode || ''} · ${socketState}`}</p></div>; }
function AuthFailure() { const { authError, leaveRoom } = useRoom(); return <div className="loading-screen"><div className="error-icon"><X /></div><h2>Unable to join room</h2><p>{authError}</p><button className="primary-btn" onClick={leaveRoom}>Return to join screen</button></div>; }

function RoomApp() {
  const { room, auth, credentials, leaveRoom, action, players, teamMeta, notify } = useRoom();
  const myTeam = room.participants.find((p) => p.id === auth?.participantId)?.teamCode || auth?.teamCode || null;
  const isHost = auth?.role === 'host';
  const [mobileMenu, setMobileMenu] = useState(false);
  const needsTeam = !isHost && !myTeam;
  if (needsTeam) return <ClaimTeam />;
  return <div className="app-shell">
    <header className="topbar">
      <div className="topbar-left"><BrandMark /><span className="topbar-divider" /><span className="season-label">MOCK MINI AUCTION <b>2027</b></span></div>
      <button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)}><Menu size={19} /></button>
      <nav className={`main-nav ${mobileMenu ? 'open' : ''}`}>
        <NavItem to="/auction" icon={<LayoutDashboard size={15} />} onClick={() => setMobileMenu(false)}>Auction room</NavItem>
        <NavItem to="/squads" icon={<Users size={15} />} onClick={() => setMobileMenu(false)}>Squads</NavItem>
        <NavItem to="/players" icon={<Search size={15} />} onClick={() => setMobileMenu(false)}>Player pool</NavItem>
        <NavItem to="/purses" icon={<Wallet size={15} />} onClick={() => setMobileMenu(false)}>Team purses</NavItem>
        <NavItem to="/activity" icon={<Activity size={15} />} onClick={() => setMobileMenu(false)}>Activity</NavItem>
        {isHost && <NavItem to="/host" icon={<ShieldCheck size={15} />} onClick={() => setMobileMenu(false)}>Host controls</NavItem>}
        {room.phase === 'playing_xi' || room.phase === 'results' ? <NavItem to="/lineups" icon={<Trophy size={15} />} onClick={() => setMobileMenu(false)}>Playing XI</NavItem> : null}
      </nav>
      <div className="topbar-right">
        <div className={`connection-pill ${room.paused ? 'paused' : ''}`}><span className="live-pip" />{room.resultNotice ? 'RESULT' : room.paused ? 'PAUSED' : room.phase === 'auction' || room.phase === 'unsold_auction' ? 'LIVE' : room.phase.replaceAll('_',' ').toUpperCase()}</div>
        <div className="room-chip"><span>ROOM</span><b>{room.roomCode}</b></div>
        <button className="access-code-chip" title={isHost ? 'Copy host access key' : 'Copy your personal reconnect code'} onClick={() => { const code = isHost ? credentials?.hostAccessCode : credentials?.accessCode; if (!code) return notify('Access code is not available on this device.', 'error'); if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => notify(isHost ? 'Host access key copied.' : 'Personal reconnect code copied.')).catch(() => notify(`Your code: ${code}`)); else notify(`Your code: ${code}`); }}><span>{isHost ? 'HOST KEY' : 'MY CODE'}</span><b>{isHost ? '••••••••' : (credentials?.accessCode ? `${credentials.accessCode.slice(0,5)}…` : 'MISSING')}</b><Copy size={13}/></button>
        <button className="logout-button" title="Leave this device" onClick={leaveRoom}><LogOut size={16} /></button>
      </div>
    </header>
    {room.resultNotice && <div className="auction-result-overlay"><AuctionResultBanner result={room.resultNotice} teams={room.teams} /></div>}
    {room.phase === 'set_break' && <div className="global-phase-alert"><SetBreakNotice room={room} isHost={isHost} action={action} /></div>}
    <main className="main-content">
      <Routes>
        <Route path="/" element={<Navigate to="/auction" replace />} />
        <Route path="/auction" element={<AuctionPage myTeam={myTeam} isHost={isHost} />} />
        <Route path="/squads" element={<SquadsPage />} />
        <Route path="/players" element={<PlayerPoolPage />} />
        <Route path="/purses" element={<PursesPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/host" element={isHost ? <HostPage /> : <Navigate to="/auction" replace />} />
        <Route path="/lineups" element={<LineupPage myTeam={myTeam} isHost={isHost} />} />
        <Route path="*" element={<Navigate to="/auction" replace />} />
      </Routes>
    </main>
    {(room.phase === 'auction' || room.phase === 'unsold_auction') && room.currentLot && <BidDock myTeam={myTeam} isHost={isHost} />}
    <footer className="app-footer"><span>IPL 2027 MOCK MINI AUCTION</span><span>ALL AMOUNTS IN ₹ LAKHS · MAX 25 PLAYERS · MAX 8 OVERSEAS</span></footer>
  </div>;
}
function NavItem({ to, icon, children, onClick }) { return <NavLink to={to} onClick={onClick} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>{icon}<span>{children}</span></NavLink>; }

function ClaimTeam() {
  const { room, auth, action, leaveRoom } = useRoom();
  const occupied = new Set(room.participants.filter((p) => p.teamCode).map((p) => p.teamCode));
  const teams = Object.values(room.teams);
  const [loading, setLoading] = useState('');
  const claim = async (code) => { setLoading(code); const r = await action('team:claim', { teamCode: code }); setLoading(''); if (r?.ok) { /* state arrives over socket */ } };
  return <div className="claim-shell">
    <div className="claim-head"><BrandMark /><div className="room-tag">ROOM <b>{room.roomCode}</b></div></div>
    <div className="claim-panel">
      <div className="eyebrow"><span className="live-pip" /> TEAM REGISTRATION</div>
      <h1>Choose your <em>franchise.</em></h1>
      <p>Welcome, {auth?.displayName}. Select one available team. Once claimed, it is reserved for your personal access code.</p>
      <div className="claim-grid">
        {teams.map((team) => {
          const taken = occupied.has(team.code);
          return <button key={team.code} disabled={taken || Boolean(loading)} onClick={() => claim(team.code)} className={`claim-team ${taken ? 'taken' : ''}`} style={{ '--team': team.color }}>
            <TeamBadge team={team} large /><span className="claim-team-copy"><b>{team.code}</b><small>{team.name}</small></span>
            <span className="claim-status">{loading === team.code ? 'CLAIMING…' : taken ? 'TAKEN' : 'AVAILABLE'}</span>
            {!taken && <ArrowRight size={16} />}
          </button>;
        })}
      </div>
      <div className="claim-foot"><span><ShieldCheck size={14} /> One team per participant</span><button className="text-button" onClick={leaveRoom}>Leave room</button></div>
    </div>
  </div>;
}

function TeamBadge({ team, large = false }) { if (!team) return <span className={`team-badge ${large ? 'large' : ''}`}>IPL</span>; return <span className={`team-badge ${large ? 'large' : ''}`} style={{ '--team': team.color }}><span>{team.code}</span></span>; }
function TeamName({ team, showFull = false }) { return <span className="team-name-wrap"><b>{team.code}</b>{showFull && <small>{team.name}</small>}</span>; }

function PageTitle({ eyebrow, title, sub, right }) { return <div className="page-title-row"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{right && <div className="page-title-actions">{right}</div>}</div>; }

function AuctionPage({ myTeam, isHost }) {
  const { room, players } = useRoom();
  const lot = room.currentLot;
  const player = lot ? players.find((p) => p.id === lot.playerId) : null;
  const team = myTeam ? room.teams[myTeam] : null;
  const timer = timeLeft(lot);
  const activeBids = room.history.filter((h) => h.type === 'bid').slice(0, 5);
  const nextQueue = useMemo(() => {
    if (!room.currentLot) return [];
    if (room.currentLot.isUnsold) return room.unsoldQueue.slice(Math.max(0, room.unsoldQueue.indexOf(room.currentLot.playerId) + 1), Math.max(0, room.unsoldQueue.indexOf(room.currentLot.playerId) + 6));
    const q = [];
    for (let s = room.currentSet; s <= 39 && q.length < 5; s++) {
      const ids = room.setQueues?.[s] || [];
      const from = s === room.currentSet ? (room.setCursor || 0) + 1 : 0;
      for (const id of ids.slice(from)) { if (!room.soldIds.includes(id)) q.push(id); if (q.length >= 5) break; }
    }
    return q;
  }, [room.currentLot, room.currentSet, room.setCursor, room.unsoldQueue, room.soldIds]);
  return <>
    <PageTitle eyebrow="LIVE AUCTION FLOOR" title="Auction room" sub={room.phase === 'set_break' ? `Set ${room.currentSet} of 39 is ready. The host controls when bidding resumes.` : `Set ${Math.min(room.currentSet || 1, 39)} of 39 · ${room.phase === 'unsold_auction' ? `Unsold round ${room.nominationRound}` : 'Player order randomized within each set'}`} right={<div className="stat-pill"><span className="live-pip" />{room.resultNotice ? 'RESULT ANNOUNCEMENT' : room.phase === 'waiting_unsold' ? 'MAIN AUCTION COMPLETE' : room.phase === 'set_break' ? 'WAITING FOR HOST' : room.paused ? 'AUCTION PAUSED' : room.phase === 'auction' || room.phase === 'unsold_auction' ? 'BIDDING LIVE' : room.phase.replaceAll('_',' ').toUpperCase()}</div>} />
    {room.phase === 'lobby' && <LobbyWaiting />}
    {room.phase === 'waiting_unsold' && <WaitingUnsold isHost={isHost} />}
    {room.phase === 'needs_host' && <NeedsHost />}
    {room.phase === 'unsold_nominations' && <NominationPanel myTeam={myTeam} isHost={isHost} />}
    {(room.phase === 'auction' || room.phase === 'unsold_auction') && lot && player && <div className="auction-layout">
      <section className="auction-main-column">
        <div className="player-spotlight panel">
          <div className="player-info-block"><PlayerAvatar player={player} size="xl" /><div className="player-heading"><div className="player-meta"><span className="meta-tag">{player.setCode}</span><span className="meta-tag">{player.category}</span><span className="country-tag"><span className="flag-dot">{player.overseas ? '✦' : '🇮🇳'}</span>{player.country}</span></div><h2>{player.name}</h2><p>{player.specialism}{player.battingHand ? ` · ${player.battingHand}` : ''}{player.bowlingStyle ? ` · ${player.bowlingStyle}` : ''}</p><div className="player-facts"><span><small>AGE</small><b>{player.age ?? '—'}</b></span><span><small>TEST</small><b>{player.testCaps ?? '—'}</b></span><span><small>ODI</small><b>{player.odiCaps ?? '—'}</b></span><span><small>T20I</small><b>{player.t20Caps ?? '—'}</b></span><span><small>IPL</small><b>{player.iplAppearances ?? '—'}</b></span></div><div className="player-source-details"><span>DOB <b>{player.dob || '—'}</b></span><span>STATE ASSOCIATION <b>{player.association || '—'}</b></span><span>IPL 2026 TEAM <b>{player.ipl2026Team || '—'}</b></span><span>IPL 2026 APPS <b>{player.ipl2026Appearances ?? '—'}</b></span><span>REGISTRATION <b>{player.category}</b></span></div></div></div>
          <div className="timer-block"><TimerRing seconds={timer} paused={room.paused} /></div>
        </div>
        <div className="bid-summary panel">
          <div className="bid-summary-cell"><small>BASE PRICE</small><strong>{money(lot.basePrice)}</strong></div>
          <div className="bid-summary-cell current"><small>CURRENT BID</small><strong>{lot.highestBidder ? money(lot.currentBid) : '—'}</strong><span>{lot.highestBidder ? 'Current highest offer' : 'Waiting for opening bid'}</span></div>
          <div className="bid-summary-cell highest"><small>HIGHEST BIDDER</small>{lot.highestBidder ? <div className="highest-team"><TeamBadge team={room.teams[lot.highestBidder]} /><b>{lot.highestBidder}</b></div> : <span className="muted-inline">No bids yet</span>}</div>
        </div>
        <div className="auction-status-strip"><span><CircleDot size={14} /> {room.paused ? 'Bidding paused by host' : 'Every valid bid resets the clock to 10 seconds'}</span><span>Next bid <b>{money(nextBidFor(lot))}</b></span></div>
        <div className="on-deck panel"><div className="section-heading"><div><h3>Coming up</h3><p>Next players in the auction sequence</p></div><span className="count-chip">{nextQueue.length} queued</span></div><div className="on-deck-grid">{nextQueue.length ? nextQueue.map((pid) => { const p = players.find((x) => x.id === pid); return p ? <div className="queue-card" key={pid}><PlayerAvatar player={p} size="sm" /><div><b>{p.name}</b><small>{p.specialism} · {p.setCode}</small></div><strong>{money(p.basePrice)}</strong></div> : null; }) : <div className="empty-inline">No more players in this queue.</div>}</div></div>
      </section>
      <aside className="auction-side-column">
        <div className="panel side-panel"><div className="section-heading"><div><h3>Franchise overview</h3><p>Purse · squad · overseas slots</p></div><NavLink to="/purses" className="tiny-link">View all</NavLink></div><div className="franchise-list">{Object.values(room.teams).map((t) => <FranchiseMini key={t.code} team={t} />)}</div></div>
        <div className="panel side-panel"><div className="section-heading"><div><h3>Live bid activity</h3><p>Latest offers in this room</p></div><Activity size={16} className="muted-icon" /></div>{activeBids.length ? <div className="activity-feed compact">{activeBids.map((h) => <ActivityItem key={h.id} item={h} team={room.teams[h.teamCode]} />)}</div> : <div className="empty-state compact-empty"><Gavel size={22} /><span>Waiting for the first bid.</span></div>}</div>
        {team && <div className="panel own-team-panel"><div className="own-team-label"><TeamBadge team={team} /><span>YOUR FRANCHISE</span><b>{team.code}</b></div><div className="own-team-stats"><div><strong>{money(team.purse)}</strong><small>AVAILABLE PURSE</small></div><div><strong>{team.slotsRemaining}</strong><small>SQUAD SLOTS LEFT</small></div><div><strong>{team.overseasSlotsRemaining}</strong><small>OVERSEAS LEFT</small></div></div><div className="reserve-note"><Info size={13} /> ₹30L must remain available per unfilled squad slot.</div></div>}
      </aside>
    </div>}
    {room.phase === 'playing_xi' && <PhaseCard title="Squads complete" text="All 10 franchises have reached 25 players. Choose your 11 starters and 2 Impact Players." action={<NavLink to="/lineups" className="primary-btn">Select playing XI <ArrowRight size={16} /></NavLink>} />}
    {room.phase === 'results' && <PhaseCard title="Auction complete" text="The final squads and submitted playing combinations are ready to view." action={<NavLink to="/lineups" className="primary-btn">View final teams <Trophy size={16} /></NavLink>} />}
    <div className="auction-progress-line"><div><span>AUCTION PROGRESS</span><b>{room.totals.sold + room.totals.unsold} / {room.totals.playerPool} players processed</b></div><div className="progress-track"><i style={{ width: `${Math.min(100, ((room.totals.sold + room.totals.unsold) / room.totals.playerPool) * 100)}%` }} /></div><div className="progress-numbers"><span>{room.totals.sold} sold</span><span>{room.totals.unsold} unsold / skipped</span><span>{room.totals.completedTeams}/10 squads complete</span></div></div>
  </>;
}
function TimerRing({ seconds, paused }) { const whole = Math.ceil(seconds); const progress = Math.max(0, Math.min(1, seconds / 10)); return <div className={`timer-ring ${seconds <= 3 ? 'urgent' : ''} ${paused ? 'paused' : ''}`} style={{ '--timer': `${progress * 100}%` }}><div><strong>{paused ? 'Ⅱ' : whole.toString().padStart(2, '0')}</strong><small>{paused ? 'PAUSED' : 'SECONDS'}</small></div></div>; }
function PlayerAvatar({ player, size = 'md' }) {
  const seed = (player?.id || player?.name || 'IPL').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const jersey = ['#1886d6','#2472c7','#249b8d','#b15fdb','#d17e3b'][seed % 5];
  const accent = ['#d5ecff','#ffe1b9','#d9d0ff','#c4f1e8'][seed % 4];
  return <div className={`avatar-illustration avatar-${size}`} style={{ '--jersey': jersey, '--accent': accent }} aria-label={`Illustrated avatar for ${player?.name || 'player'}`}>
    <svg viewBox="0 0 120 120" role="img" aria-hidden="true"><defs><linearGradient id={`bg-${player?.id || seed}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={accent} stopOpacity=".24"/><stop offset="1" stopColor={jersey} stopOpacity=".18"/></linearGradient></defs><rect width="120" height="120" rx="16" fill={`url(#bg-${player?.id || seed})`} /><circle cx="60" cy="45" r="24" fill="#b97957"/><path d="M35 43c1-22 13-31 27-31 18 0 29 12 26 33-6-7-12-10-20-11-10 0-21 6-33 9Z" fill="#17212c"/><path d="M42 58c5 8 11 12 18 12s14-4 19-12l5 11 18 10c7 4 11 14 13 41H5c2-27 7-37 15-41l17-10Z" fill={jersey}/><path d="M43 72 60 85l17-13 9 11-26 23-26-23Z" fill={accent} opacity=".86"/><path d="M50 47h2m16 0h2" stroke="#2b211e" strokeWidth="3" strokeLinecap="round"/><path d="M54 58q6 4 12 0" stroke="#6b4034" strokeWidth="2" fill="none" strokeLinecap="round"/><path d="M36 38q12-18 35-13" stroke="#273342" strokeWidth="6" fill="none" strokeLinecap="round"/></svg>
    <span className="avatar-initials">{shortName(player?.name)}</span>
  </div>;
}
function FranchiseMini({ team }) { return <div className="franchise-mini"><TeamBadge team={team} /><div className="franchise-mini-main"><div><b>{team.code}</b><span>{team.playerCount}/25</span></div><div className="mini-track"><i style={{ width: `${Math.min(100, team.playerCount / 25 * 100)}%`, background: team.color }} /></div><small>{team.overseasCount}/8 overseas · {team.slotsRemaining} slots left</small></div><strong>{money(team.purse)}</strong></div>; }
function ActivityItem({ item, team }) { const label = item.type === 'bid' ? 'BID' : item.type === 'sold' ? 'SOLD' : item.type === 'unsold' ? 'UNSOLD' : item.type.toUpperCase(); return <div className="activity-item"><TeamBadge team={team} /><div><b>{item.playerName || item.teamCode || label}</b><small>{item.text}</small></div>{item.amount != null && <strong>{money(item.amount)}</strong>}</div>; }
function LobbyWaiting() { const { room, auth, credentials, notify } = useRoom(); const copy = (text) => { navigator.clipboard?.writeText(text).then(() => notify('Copied to clipboard.')).catch(() => notify('Could not copy automatically.')); }; return <div className="waiting-panel panel"><div className="waiting-icon"><Users size={25} /></div><div><h2>Waiting for teams to join</h2><p>Share the room code with participants. Teams can claim an available franchise before or after the host starts the auction.</p><div className="share-codes"><div><span>ROOM CODE</span><b>{room.roomCode}</b><button onClick={() => copy(room.roomCode)}><Copy size={14}/></button></div>{auth?.role === 'host' && credentials?.hostAccessCode && <div><span>HOST KEY</span><b>{credentials.hostAccessCode}</b><button onClick={() => copy(credentials.hostAccessCode)}><Copy size={14}/></button></div>}</div></div></div>; }
function WaitingUnsold({ isHost }) { const { room, action } = useRoom(); return <div className="phase-banner panel"><div className="phase-banner-icon"><RefreshCw /></div><div className="phase-banner-copy"><h2>All 39 sets are complete</h2><p>{room.unsoldIds.length} players are in the unsold / skipped pool. Teams still needing players can nominate up to five for the re-auction.</p></div>{isHost && <button className="primary-btn" onClick={() => action('host:control', { type: 'open_unsold' })}>Open unsold nominations <ArrowRight size={16}/></button>}</div>; }
function AuctionResultBanner({ result, teams }) {
  const sold = result.kind === 'sold';
  const team = sold ? teams[result.teamCode] : null;
  return <div className={`auction-result-banner panel ${sold ? 'sold' : 'unsold'}`} role="status" aria-live="polite">
    <div className="result-stamp">{sold ? <CheckCircle2 size={30}/> : <X size={30}/>}</div>
    <div className="result-copy"><strong>{sold ? 'SOLD' : 'UNSOLD'}</strong><h2>{result.playerName}</h2><p>{sold ? 'Successfully awarded to the franchise below' : 'No valid bid was placed. Player moved to the unsold pool.'}</p></div>
    {sold && <div className="result-sale"><span>SOLD TO</span><div><TeamBadge team={team}/><b>{result.teamCode}</b></div><strong>{money(result.amount)}</strong></div>}
  </div>;
}
function SetBreakNotice({ room, isHost, action }) {
  const startNext = () => action('host:control', { type: 'start_next_set' });
  return <div className="set-break-banner panel">
    <div className="set-break-icon"><Pause size={24}/></div>
    <div className="set-break-copy"><span>HOST CONTROLLED SET BREAK</span><h2>Set {room.currentSet} is ready</h2><p>The previous set is complete. Bidding will remain stopped until the host starts the next set.</p></div>
    {isHost ? <button className="primary-btn" onClick={startNext}><Play size={17}/> Start Set {room.currentSet}</button> : <div className="host-waiting-label"><Clock3 size={16}/> Waiting for host</div>}
  </div>;
}
function NeedsHost() { const { room, auth } = useRoom(); return <PhaseCard title="Host attention needed" text={`The unsold pool is empty while ${10 - room.totals.completedTeams} teams still need players. The host can add a replacement player or adjust a squad from Host Controls.`} action={auth?.role === 'host' ? <NavLink className="primary-btn" to="/host">Open host controls</NavLink> : null} />; }
function PhaseCard({ title, text, action }) { return <div className="phase-card panel"><div className="phase-card-icon"><Trophy size={25}/></div><div><h2>{title}</h2><p>{text}</p></div>{action}</div>; }

function BidDock({ myTeam, isHost }) {
  const { room, action } = useRoom();
  const [hostTeam, setHostTeam] = useState(TEAM_META_FALLBACK[0]?.code || 'CSK');
  const [busy, setBusy] = useState(false);
  const lot = room.currentLot; const teamCode = isHost ? hostTeam : myTeam; const team = room.teams[teamCode];
  const next = nextBidFor(lot); const player = useRoom().players.find((p) => p.id === lot.playerId);
  const slotsAfter = (team?.slotsRemaining || 0) - 1; const minReserveAfter = Math.max(0, slotsAfter) * MIN_RESERVE;
  const valid = Boolean(team && !room.paused && room.phase !== 'results' && team.slotsRemaining > 0 && (lot.highestBidder !== teamCode) && (!player?.overseas || team.overseasCount < MAX_OVERSEAS) && team.purse - next >= minReserveAfter && team.purse >= next);
  const place = async () => { setBusy(true); await action('auction:bid', isHost ? { teamCode } : {}); setBusy(false); };
  const pass = async () => action('auction:pass');
  return <div className="bid-dock"><div className="dock-player"><PlayerAvatar player={player} size="xs" /><div><small>ON THE BLOCK</small><b>{player?.name || 'Current player'}</b></div></div><div className="dock-current"><small>CURRENT BID</small><strong>{lot.highestBidder ? money(lot.currentBid) : 'Opening at base price'}</strong><span>{lot.highestBidder ? `${lot.highestBidder} is highest` : 'No bid placed'}</span></div><div className="dock-team-select">{isHost ? <><label>BID FOR</label><select value={hostTeam} onChange={(e) => setHostTeam(e.target.value)}>{Object.values(room.teams).map((t) => <option value={t.code} key={t.code}>{t.code} · {t.slotsRemaining} slots</option>)}</select></> : <><label>YOUR TEAM</label><b>{teamCode}</b></>}</div><div className="dock-bid-area"><span className="next-bid-label">NEXT BID <b>{money(next)}</b></span><button className="primary-btn dock-bid-button" onClick={place} disabled={!valid || busy}>{busy ? 'Placing…' : `BID ${money(next)}`} <ArrowRight size={16}/></button></div><div className="dock-timer"><TimerRing seconds={timeLeft(lot)} paused={room.paused}/></div>{!isHost && <button className="dock-pass" title="Pass on this player" onClick={pass}><X size={16}/></button>}</div>;
}

function SquadsPage() {
  const { room } = useRoom(); const [selected, setSelected] = useState('CSK');
  const team = room.teams[selected];
  return <><PageTitle eyebrow="FRANCHISE ROSTERS" title="Team squads" sub="View every retained and auctioned player, remaining squad slots and overseas count." right={<div className="stat-pill"><Users size={15}/>{Object.values(room.teams).reduce((n,t) => n + t.playerCount,0)} / 250 players</div>} />
    <div className="squads-layout"><div className="team-selector-list">{Object.values(room.teams).map((t) => <button key={t.code} onClick={() => setSelected(t.code)} className={`team-select-card ${selected === t.code ? 'active' : ''}`} style={{ '--team': t.color }}><TeamBadge team={t}/><div><b>{t.code}</b><small>{t.playerCount}/25 players</small></div><strong>{money(t.purse)}</strong></button>)}</div>
      <div className="squad-detail panel"><div className="squad-detail-head"><div className="squad-team-title"><TeamBadge team={team} large/><div><h2>{team.name}</h2><p>{team.code} · Retained squad + auction purchases</p></div></div><div className="squad-purse"><small>AVAILABLE PURSE</small><strong>{money(team.purse)}</strong></div></div>
        <div className="squad-metrics"><Metric label="Players" value={`${team.playerCount}/25`} sub={`${team.slotsRemaining} slots remaining`} /><Metric label="Overseas" value={`${team.overseasCount}/8`} sub={`${team.overseasSlotsRemaining} overseas slots`} /><Metric label="Minimum reserve" value={money(team.minReserve)} sub="₹30L per remaining slot" /></div>
        <div className="squad-progress"><div className="progress-track"><i style={{ width: `${team.playerCount / 25 * 100}%`, background: team.color }}/></div><div><span>{team.playerCount} players</span><span>{team.slotsRemaining} slots open</span></div></div>
        <div className="roster-table-wrap"><table className="data-table"><thead><tr><th>PLAYER</th><th>TYPE</th><th>COUNTRY</th><th>STATUS</th><th className="right">PRICE</th></tr></thead><tbody>{team.roster.map((p) => <tr key={p.id}><td><b>{p.name}</b></td><td>{p.specialism || '—'}</td><td>{p.country || (p.overseas ? 'Overseas' : 'India')}</td><td><span className={`status-label ${p.retained ? 'retained' : 'bought'}`}>{p.retained ? 'RETAINED' : 'BOUGHT'}</span></td><td className="right"><b>{money(p.price)}</b></td></tr>)}</tbody></table>{team.roster.length === 0 && <div className="empty-state">No players in this squad yet.</div>}</div>
      </div></div>
  </>;
}
function Metric({ label, value, sub }) { return <div className="metric"><small>{label}</small><strong>{value}</strong><span>{sub}</span></div>; }

function PlayerPoolPage() {
  const { players, room } = useRoom(); const [query, setQuery] = useState(''); const [role, setRole] = useState('All roles'); const [country, setCountry] = useState('All countries'); const [setNo, setSetNo] = useState('All sets'); const [status, setStatus] = useState('All status'); const [page, setPage] = useState(1);
  const saleMap = useMemo(() => new Map(room.sales.map((s) => [s.playerId, s])), [room.sales]);
  const filtered = useMemo(() => players.filter((p) => {
    const q = query.trim().toLowerCase(); if (q && !`${p.name} ${p.country} ${p.setCode} ${p.specialism}`.toLowerCase().includes(q)) return false;
    if (role !== 'All roles' && p.specialism !== role) return false;
    if (country !== 'All countries' && p.country !== country) return false;
    if (setNo !== 'All sets' && p.setNo !== Number(setNo)) return false;
    const st = saleMap.has(p.id) ? 'Sold' : room.unsoldIds.includes(p.id) ? 'Unsold' : room.currentLot?.playerId === p.id ? 'Live' : 'Available';
    if (status !== 'All status' && st !== status) return false;
    return true;
  }), [players, query, role, country, setNo, status, saleMap, room.unsoldIds, room.currentLot]);
  const pageSize = 28; const pages = Math.max(1, Math.ceil(filtered.length / pageSize)); const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => setPage(1), [query, role, country, setNo, status]);
  return <><PageTitle eyebrow="OFFICIAL AUCTION REGISTER" title="Player pool" sub="Search the 282-player auction list and track sold, unsold and upcoming players." right={<div className="stat-pill"><Users size={15}/>{players.length} listed players</div>} />
    <div className="filter-panel panel"><div className="search-box"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search player, country, skill or set…" /></div><select value={role} onChange={(e) => setRole(e.target.value)}><option>All roles</option>{['BATTER','ALL-ROUNDER','WICKETKEEPER','BOWLER'].map((x) => <option key={x}>{x}</option>)}</select><select value={country} onChange={(e) => setCountry(e.target.value)}><option>All countries</option>{[...new Set(players.map((p) => p.country))].sort().map((x) => <option key={x}>{x}</option>)}</select><select value={setNo} onChange={(e) => setSetNo(e.target.value)}><option>All sets</option>{Array.from({length:39},(_,i)=>i+1).map((x)=><option key={x} value={x}>Set {x}</option>)}</select><select value={status} onChange={(e) => setStatus(e.target.value)}><option>All status</option><option>Live</option><option>Available</option><option>Sold</option><option>Unsold</option></select></div>
    <div className="table-card panel"><div className="table-card-head"><div><b>{number(filtered.length)} players</b><span> · showing page {page} of {pages}</span></div><div className="pool-legend"><span className="legend-dot live"/>Live<span className="legend-dot sold"/>Sold<span className="legend-dot unsold"/>Unsold</div></div><div className="player-pool-table"><table className="data-table"><thead><tr><th>PLAYER</th><th>SET</th><th>COUNTRY</th><th>ROLE</th><th>STATUS</th><th className="right">BASE PRICE</th></tr></thead><tbody>{visible.map((p) => { const sale = saleMap.get(p.id); const live = room.currentLot?.playerId === p.id; const unsold = room.unsoldIds.includes(p.id); return <tr key={p.id}><td><div className="pool-player"><PlayerAvatar player={p} size="xs"/><div><b>{p.name}</b><small>{p.category} · {p.battingHand || '—'}</small></div></div></td><td><span className="meta-tag">{p.setNo} · {p.setCode}</span></td><td>{p.country}</td><td>{p.specialism}</td><td>{sale ? <span className="status-label bought">SOLD · {sale.teamCode}</span> : live ? <span className="status-label live-status">LIVE NOW</span> : unsold ? <span className="status-label unsold-status">UNSOLD / SKIPPED</span> : <span className="status-label available-status">AVAILABLE</span>}</td><td className="right"><b>{money(p.basePrice)}</b></td></tr>; })}</tbody></table>{!visible.length && <div className="empty-state">No players match those filters.</div>}</div><div className="pagination"><button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><span>Page {page} / {pages}</span><button disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button></div></div>
  </>;
}

function PursesPage() {
  const { room } = useRoom(); const teams = Object.values(room.teams).sort((a,b) => a.purse - b.purse);
  return <><PageTitle eyebrow="LIVE FRANCHISE BALANCES" title="Team purse & slots" sub="Every franchise's remaining budget, squad size, overseas slots and mandatory reserve." right={<div className="stat-pill"><Wallet size={15}/>{money(teams.reduce((n,t)=>n+t.purse,0))} combined purse</div>} />
    <div className="purse-grid">{teams.map((team) => <div key={team.code} className="purse-card panel" style={{ '--team': team.color }}><div className="purse-card-head"><TeamBadge team={team} large/><div><b>{team.code}</b><small>{team.name}</small></div><span className="team-position">{team.playerCount === 25 ? 'FULL' : `${team.slotsRemaining} SLOTS`}</span></div><div className="purse-value"><small>REMAINING PURSE</small><strong>{money(team.purse)}</strong></div><div className="purse-meter"><div className="purse-meter-head"><span>Squad completion</span><b>{team.playerCount}/25</b></div><div className="progress-track"><i style={{width:`${team.playerCount/25*100}%`,background:team.color}}/></div></div><div className="purse-stats"><div><small>OVERSEAS</small><b>{team.overseasCount}/8</b></div><div><small>OVERSEAS LEFT</small><b>{team.overseasSlotsRemaining}</b></div><div><small>MIN RESERVE</small><b>{money(team.minReserve)}</b></div></div><div className={`purse-health ${team.purse >= team.minReserve ? 'healthy' : 'warning'}`}>{team.purse >= team.minReserve ? <CheckCircle2 size={14}/> : <Info size={14}/>} {team.purse >= team.minReserve ? 'Minimum squad reserve covered' : 'Below minimum squad reserve'}</div></div>)}</div>
  </>;
}

function ActivityPage() {
  const { room } = useRoom();
  return <><PageTitle eyebrow="ROOM EVENT LOG" title="Auction activity" sub="Live bidding, completed sales, unsold players, nominations and team submissions." right={<div className="stat-pill"><Activity size={15}/>{room.history.length} recent events</div>} />
    <div className="activity-page-grid"><div className="panel activity-timeline"><div className="section-heading"><div><h3>Latest activity</h3><p>Most recent events appear first</p></div><span className="count-chip">LIVE FEED</span></div>{room.history.length ? room.history.map((item) => <ActivityItem key={item.id} item={item} team={room.teams[item.teamCode]}/>) : <div className="empty-state"><Activity size={25}/><span>No auction activity yet.</span></div>}</div><div className="activity-summary"><div className="panel summary-card"><small>PLAYERS SOLD</small><strong>{room.totals.sold}</strong><span>Across all 10 teams</span></div><div className="panel summary-card"><small>UNSOLD / SKIPPED</small><strong>{room.totals.unsold}</strong><span>Available for nominations</span></div><div className="panel summary-card"><small>COMPLETED SQUADS</small><strong>{room.totals.completedTeams}/10</strong><span>25 players each</span></div></div></div>
  </>;
}

function NominationPanel({ myTeam, isHost }) {
  const { room, players, action } = useRoom(); const [selected, setSelected] = useState([]); const [hostTeam, setHostTeam] = useState('CSK'); const teamCode = isHost ? hostTeam : myTeam; const team = room.teams[teamCode];
  const eligible = room.unsoldIds.map((id) => players.find((p) => p.id === id)).filter(Boolean);
  const submitted = Boolean(room.nominations?.[teamCode]);
  const toggle = (pid) => setSelected((cur) => cur.includes(pid) ? cur.filter((x) => x !== pid) : cur.length < 5 ? [...cur, pid] : cur);
  const submit = async () => { const r = await action('nominations:submit', { teamCode, playerIds: selected }); if (r?.ok) setSelected([]); };
  return <div className="nomination-panel panel"><div className="section-heading"><div><h2>Unsold player nominations</h2><p>Choose up to five players your team would like to bring back into the auction. All teams can bid on nominated players.</p></div><span className="count-chip">ROUND {room.nominationRound}</span></div><div className="nomination-controls">{isHost && <label>SUBMIT FOR TEAM<select value={hostTeam} onChange={(e) => setHostTeam(e.target.value)}>{Object.values(room.teams).map((t)=><option key={t.code} value={t.code}>{t.code}</option>)}</select></label>}<div className="nomination-status"><b>{teamCode}</b><span>{submitted ? `${room.nominations[teamCode]?.length || 0} nominated` : `${team?.slotsRemaining || 0} squad slots still needed`}</span></div><button className="primary-btn" onClick={submit} disabled={submitted || !selected.length || !team || team.slotsRemaining === 0}>Submit {selected.length}/5 nominations <Check size={15}/></button>{isHost && <button className="secondary-btn" onClick={() => action('host:control',{type:'start_unsold_round'})}>Start re-auction now</button>}</div><div className="nomination-list">{eligible.map((p) => <button className={`nomination-player ${selected.includes(p.id) ? 'selected' : ''}`} onClick={() => toggle(p.id)} key={p.id} disabled={submitted}><span className="checkbox-visual">{selected.includes(p.id) && <Check size={13}/>}</span><div><b>{p.name}</b><small>{p.specialism} · {p.country} · Set {p.setNo}</small></div><strong>{money(p.basePrice)}</strong></button>)}{!eligible.length && <div className="empty-state">No unsold players are currently available.</div>}</div><p className="nomination-footnote">{Object.keys(room.nominations || {}).length} team(s) have submitted nominations. The re-auction starts when all teams still needing players submit, or the host starts it.</p></div>;
}

function HostPage() {
  const { room, action, players } = useRoom();
  const [purseTeam, setPurseTeam] = useState('CSK'); const [purse, setPurse] = useState(String(room.teams.CSK.purse));
  const [customTeam, setCustomTeam] = useState('CSK'); const [customName, setCustomName] = useState(''); const [customPrice, setCustomPrice] = useState('30'); const [customOverseas, setCustomOverseas] = useState(false);
  const [removeTeam, setRemoveTeam] = useState('CSK'); const [removeId, setRemoveId] = useState('');
  const [transferFrom, setTransferFrom] = useState('CSK'); const [transferTo, setTransferTo] = useState('DC'); const [transferId, setTransferId] = useState('');
  const [forceTeam, setForceTeam] = useState('CSK'); const [forceAmount, setForceAmount] = useState('');
  const [participantCodes, setParticipantCodes] = useState({}); const [assign, setAssign] = useState({}); const [skipSetNo, setSkipSetNo] = useState(String(Math.min(39, Math.max(1, room.currentSet || 1))));
  useEffect(() => { setSkipSetNo(String(Math.min(39, Math.max(1, room.currentSet || 1)))); }, [room.currentSet]);
  const live = ['auction','unsold_auction'].includes(room.phase);
  const teamOptions = Object.values(room.teams);
  const hostAction = async (payload) => action('host:control', payload);
  const transferPlayers = room.teams[transferFrom]?.roster || [];
  const removePlayers = room.teams[removeTeam]?.roster || [];
  const currentPlayer = players.find((p) => p.id === room.currentLot?.playerId);
  const regen = async (participantId) => { const r = await action('host:regenerate_code',{participantId}); if (r?.ok) { setParticipantCodes((p)=>({...p,[participantId]:r.accessCode})); } };
  const assignTeam = async (participantId) => { const teamCode = assign[participantId]; if (!teamCode) return; const r=await hostAction({type:'assign_team',participantId,teamCode}); if(r?.ok) setAssign((v)=>({...v,[participantId]:''})); };
  return <><PageTitle eyebrow="ADMINISTRATOR CONSOLE" title="Host controls" sub="Full room authority: auction flow, bids, teams, purses, player corrections and submissions." right={<div className="stat-pill"><ShieldCheck size={15}/> HOST ACCESS</div>} />
    <div className="host-grid">
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Auction operations</h3><p>Start, pause, resume, skip sets or end the auction.</p></div><Crown className="muted-icon"/></div><div className="host-action-grid">{room.phase === 'lobby' && <button className="primary-btn" onClick={()=>hostAction({type:'start_auction'})}><Play size={16}/> Start auction</button>}{live && !room.paused && room.currentLot && !room.resultNotice && <button className="secondary-btn" onClick={()=>hostAction({type:'pause'})}><Pause size={16}/> Pause auction</button>}{live && room.paused && <button className="primary-btn" onClick={()=>hostAction({type:'resume'})}><Play size={16}/> Resume auction</button>}{room.phase === 'waiting_unsold' || room.phase === 'needs_host' ? <button className="primary-btn" onClick={()=>hostAction({type:'open_unsold'})}><RefreshCw size={16}/> Open unsold nominations</button> : null}{room.phase === 'unsold_nominations' && <button className="secondary-btn" onClick={()=>hostAction({type:'start_unsold_round'})}><Gavel size={16}/> Start unsold re-auction</button>}<div className="form-row skip-set-row"><label>SET TO SKIP<select value={skipSetNo} onChange={(e)=>setSkipSetNo(e.target.value)}>{Array.from({length:39},(_,i)=>i+1).map((n)=><option key={n} value={n} disabled={n < room.currentSet || room.setStatuses?.[n] === 'completed' || room.setStatuses?.[n] === 'skipped'}>Set {n}{room.setStatuses?.[n] ? ` · ${room.setStatuses[n]}` : ''}</option>)}</select></label><button className="secondary-btn" onClick={()=>hostAction({type:'skip_set',setNo:Number(skipSetNo)})} disabled={!['lobby','auction','set_break'].includes(room.phase) || Boolean(room.resultNotice)}><SkipForward size={16}/> Skip selected set</button></div><button className="danger-btn" onClick={()=>{if(confirm('End the auction now? Current bids will be cancelled.')) hostAction({type:'end_auction'});}} disabled={room.phase === 'results'}><Square size={15}/> End auction</button></div><div className="admin-current"><small>{room.resultNotice ? 'LATEST RESULT' : 'CURRENT PLAYER'}</small><b>{currentPlayer?.name || room.resultNotice?.playerName || 'No player currently on the block'}</b><span>{room.phase.toUpperCase().replaceAll('_',' ')}</span></div></section>
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Bid on behalf of a team</h3><p>Use this when a participant disconnects or needs host assistance.</p></div><Gavel className="muted-icon"/></div><div className="form-row"><label>TEAM<select value={forceTeam} onChange={(e)=>setForceTeam(e.target.value)}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><div className="form-help">Next bid: <b>{money(nextBidFor(room.currentLot))}</b></div></div><button className="primary-btn wide" disabled={!live || room.paused || !room.currentLot} onClick={()=>hostAction({type:'force_bid',teamCode:forceTeam})}>Place next valid bid for {forceTeam} <ArrowRight size={16}/></button><div className="host-divider"/><div className="form-row"><label>FORCE SALE TO<select value={forceTeam} onChange={(e)=>setForceTeam(e.target.value)}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><label>SALE AMOUNT (₹ L)<input type="number" value={forceAmount} onChange={(e)=>setForceAmount(e.target.value)} placeholder={room.currentLot?.currentBid || 'Amount'} min="0"/></label></div><button className="secondary-btn wide" disabled={!live || !room.currentLot || forceAmount === ''} onClick={()=>hostAction({type:'force_sale',teamCode:forceTeam,amount:Number(forceAmount)})}>Override and award current player <BadgeCheck size={15}/></button></section>
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Correct franchise purse</h3><p>Enter the new available purse directly in lakhs.</p></div><Wallet className="muted-icon"/></div><div className="form-row"><label>TEAM<select value={purseTeam} onChange={(e)=>{setPurseTeam(e.target.value);setPurse(String(room.teams[e.target.value].purse));}}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><label>NEW PURSE (₹ L)<input type="number" min="0" value={purse} onChange={(e)=>setPurse(e.target.value)}/></label></div><button className="secondary-btn wide" onClick={()=>hostAction({type:'adjust_purse',teamCode:purseTeam,purse:Number(purse)})}>Update {purseTeam} purse</button></section>
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Add a replacement player</h3><p>Host-created player added directly to a squad.</p></div><Users className="muted-icon"/></div><div className="form-row"><label>TEAM<select value={customTeam} onChange={(e)=>setCustomTeam(e.target.value)}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><label>PRICE (₹ L)<input type="number" min="0" value={customPrice} onChange={(e)=>setCustomPrice(e.target.value)}/></label></div><label className="full-label">PLAYER NAME<input value={customName} onChange={(e)=>setCustomName(e.target.value)} placeholder="Enter replacement player name"/></label><label className="check-field"><input type="checkbox" checked={customOverseas} onChange={(e)=>setCustomOverseas(e.target.checked)}/> Overseas player</label><button className="secondary-btn wide" disabled={!customName.trim()} onClick={async()=>{const r=await hostAction({type:'add_custom_player',teamCode:customTeam,name:customName,price:Number(customPrice),overseas:customOverseas});if(r?.ok){setCustomName('');notifyHost('Custom player added.');}}}>Add player to squad</button></section>
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Remove or transfer a player</h3><p>Correct squad ownership. Removing an auction purchase refunds its recorded price.</p></div><ArrowDownUp className="muted-icon"/></div><div className="form-row"><label>FROM TEAM<select value={transferFrom} onChange={(e)=>{setTransferFrom(e.target.value);setTransferId('');}}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><label>PLAYER<select value={transferId} onChange={(e)=>setTransferId(e.target.value)}><option value="">Select player</option>{transferPlayers.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div><div className="form-row"><label>TO TEAM<select value={transferTo} onChange={(e)=>setTransferTo(e.target.value)}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><button className="secondary-btn" disabled={!transferId || transferFrom===transferTo} onClick={()=>hostAction({type:'transfer_player',fromTeam:transferFrom,toTeam:transferTo,playerId:transferId})}>Transfer player</button></div><div className="host-divider"/><div className="form-row"><label>REMOVE FROM<select value={removeTeam} onChange={(e)=>{setRemoveTeam(e.target.value);setRemoveId('');}}>{teamOptions.map((t)=><option key={t.code}>{t.code}</option>)}</select></label><label>PLAYER<select value={removeId} onChange={(e)=>setRemoveId(e.target.value)}><option value="">Select player</option>{removePlayers.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div><button className="danger-btn wide" disabled={!removeId} onClick={()=>hostAction({type:'remove_player',teamCode:removeTeam,playerId:removeId})}>Remove player from squad</button></section>
      <section className="panel host-control-card participants-card"><div className="section-heading"><div><h3>Participants & reconnect codes</h3><p>Regenerate a lost personal code or assign a franchise.</p></div><Users className="muted-icon"/></div>{room.participants.length ? room.participants.map((p)=><div key={p.id} className="participant-row"><span className={`presence-dot ${p.isConnected?'online':''}`}/><div className="participant-info"><b>{p.displayName}</b><small>{p.teamCode || 'No team claimed'} · {p.isConnected ? 'Connected' : 'Disconnected'}</small>{participantCodes[p.id] && <code className="new-access-code">{participantCodes[p.id]}</code>}</div><div className="participant-admin-actions"><select value={assign[p.id] || ''} onChange={(e)=>setAssign((v)=>({...v,[p.id]:e.target.value}))}><option value="">Assign team</option>{teamOptions.map((t)=><option key={t.code} value={t.code} disabled={room.participants.some((x)=>x.teamCode===t.code && x.id!==p.id)}>{t.code}</option>)}</select><button title="Assign selected team" onClick={()=>assignTeam(p.id)} disabled={!assign[p.id]}><Check size={15}/></button><button title="Generate a new access code" onClick={()=>regen(p.id)}><RefreshCw size={15}/></button></div></div>) : <div className="empty-inline">No participants have joined yet.</div>}</section>
      <section className="panel host-control-card"><div className="section-heading"><div><h3>Set status</h3><p>Quick overview of every franchise.</p></div><BarChart3 className="muted-icon"/></div><div className="host-team-mini-list">{teamOptions.map((t)=><div key={t.code}><TeamBadge team={t}/><b>{t.code}</b><span>{t.playerCount}/25 · {t.overseasCount}/8 OS</span><strong>{money(t.purse)}</strong></div>)}</div></section>
    </div>
  </>;
  function notifyHost(msg) { /* state update broadcasts; action errors are already toasted */ }
}

function LineupPage({ myTeam, isHost }) {
  const { room, action } = useRoom(); const [hostTeam, setHostTeam] = useState('CSK'); const teamCode = isHost ? hostTeam : myTeam; const team = room.teams[teamCode];
  const existing = room.lineups[teamCode]; const [starters, setStarters] = useState(existing?.starters || []); const [impact, setImpact] = useState(existing?.impact || []);
  useEffect(() => { setStarters(existing?.starters || []); setImpact(existing?.impact || []); }, [teamCode, existing?.submittedAt]);
  const toggle = (pid, kind) => {
    if (existing && !isHost) return;
    if (kind === 'starter') setStarters((cur) => cur.includes(pid) ? cur.filter((x)=>x!==pid) : cur.length < 11 ? [...cur,pid] : cur);
    else setImpact((cur) => cur.includes(pid) ? cur.filter((x)=>x!==pid) : cur.length < 2 ? [...cur,pid] : cur);
  };
  const selectedIds = [...starters, ...impact]; const overseasCount = team.roster.filter((p)=>selectedIds.includes(p.id)&&p.overseas).length;
  const submit = async () => { const r=await action('xi:submit',{teamCode,starters,impact}); if(r?.ok) { /* room snapshot updates */ } };
  const deadlineSeconds = room.xiDeadlineAt ? Math.max(0,Math.ceil((room.xiDeadlineAt-Date.now())/1000)) : 0;
  return <><PageTitle eyebrow="FINAL TEAM SELECTION" title={room.phase === 'results' ? 'Final playing combinations' : 'Select playing XI'} sub="Select 11 starters and 2 Impact Players. Maximum four overseas players across all 13 selections." right={room.phase === 'playing_xi' && <div className="stat-pill"><Clock3 size={15}/>{Math.floor(deadlineSeconds/60)}:{String(deadlineSeconds%60).padStart(2,'0')} remaining</div>} />
    {isHost && <div className="host-team-picker panel"><label>VIEW / SUBMIT FOR TEAM<select value={hostTeam} onChange={(e)=>setHostTeam(e.target.value)}>{Object.values(room.teams).map((t)=><option key={t.code}>{t.code}</option>)}</select></label><span>{Object.keys(room.lineups).length}/10 teams submitted</span></div>}
    {room.phase !== 'playing_xi' && room.phase !== 'results' ? <PhaseCard title="Playing XI selection is not open" text="The selection stage opens once all ten squads reach 25 players." action={<NavLink className="secondary-btn" to="/auction">Back to auction</NavLink>} /> : <div className="lineup-layout"><div className="panel lineup-builder"><div className="section-heading"><div><h3>{team.name}</h3><p>{team.roster.length} players in squad · Select 13 different players</p></div><span className={`count-chip ${selectedIds.length === 13 ? 'complete' : ''}`}>{selectedIds.length}/13 selected</span></div><div className="lineup-slots"><div><span>STARTING 11</span><b>{starters.length}/11</b></div><div><span>IMPACT PLAYERS</span><b>{impact.length}/2</b></div><div><span>OVERSEAS USED</span><b className={overseasCount>4?'red-text':''}>{overseasCount}/4</b></div></div><div className="selection-columns"><div><div className="selection-head"><h4>Playing first innings</h4><small>11 starters</small></div>{team.roster.map((p)=>{const isSelected=starters.includes(p.id);const isImpact=impact.includes(p.id);const disabled=(Boolean(existing)&&!isHost)||(!isSelected && starters.length>=11)||isImpact;return <button key={p.id} className={`selection-player ${isSelected?'selected':''}`} onClick={()=>toggle(p.id,'starter')} disabled={disabled}><span className="select-circle">{isSelected&&<Check size={12}/>}</span><div><b>{p.name}</b><small>{p.specialism} · {p.overseas?'OVERSEAS':'INDIAN'}</small></div><span className="player-selection-price">{money(p.price)}</span></button>;})}</div><div><div className="selection-head"><h4>Impact substitutes</h4><small>2 impact</small></div>{team.roster.filter(p=>!starters.includes(p.id)).map((p)=>{const isSelected=impact.includes(p.id);const disabled=(Boolean(existing)&&!isHost)||(!isSelected&&impact.length>=2);return <button key={p.id} className={`selection-player ${isSelected?'selected impact-selected':''}`} onClick={()=>toggle(p.id,'impact')} disabled={disabled}><span className="select-circle">{isSelected&&<Check size={12}/>}</span><div><b>{p.name}</b><small>{p.specialism} · {p.overseas?'OVERSEAS':'INDIAN'}</small></div><span className="player-selection-price">{money(p.price)}</span></button>;})}</div></div><div className="lineup-submit-row"><div className={overseasCount>4?'red-text':''}><b>{13-selectedIds.length} more selection(s)</b><span>{overseasCount} overseas selected · maximum 4</span></div>{existing && !isHost ? <span className="submitted-label"><CheckCircle2 size={15}/> SUBMITTED</span> : <button className="primary-btn" onClick={submit} disabled={starters.length!==11||impact.length!==2||overseasCount>4}>{existing ? 'Update submission' : 'Submit playing XI'} <Check size={16}/></button>}</div></div>
      <div className="lineup-sidebar panel"><h3>Submission status</h3><p>All teams are visible to the full room. Once all ten teams submit, final results open immediately.</p>{Object.values(room.teams).map((t)=><div className="lineup-team-status" key={t.code}><TeamBadge team={t}/><b>{t.code}</b><span>{room.lineups[t.code] ? <CheckCircle2 size={15} className="green-icon"/> : <span className="waiting-dot"/>}</span><small>{room.lineups[t.code]?'Submitted':'Pending'}</small></div>)}</div></div>}
    {room.phase === 'results' && <FinalResults room={room} />}
  </>;
}
function FinalResults({ room }) { return <div className="final-results panel"><div className="section-heading"><div><h3>Submitted playing combinations</h3><p>All 10 teams · 11 starters + 2 Impact Players</p></div><Trophy className="gold-icon"/></div><div className="final-lineup-grid">{Object.values(room.teams).map((team)=>{const li=room.lineups[team.code];const roster=new Map(team.roster.map((p)=>[p.id,p]));return <div className="final-team-card" key={team.code}><div className="final-team-head"><TeamBadge team={team}/><b>{team.code}</b><span>{li?'SUBMITTED':'NOT SUBMITTED'}</span></div>{li ? <><small>STARTING XI</small><ol>{li.starters.map((id)=><li key={id}>{roster.get(id)?.name || 'Player'}</li>)}</ol><small>IMPACT PLAYERS</small><div className="impact-result">{li.impact.map((id)=><span key={id}>{roster.get(id)?.name || 'Player'}</span>)}</div><div className="result-overseas">{[...li.starters,...li.impact].filter(id=>roster.get(id)?.overseas).length}/4 overseas used</div></> : <div className="not-submitted">No lineup was submitted before the deadline.</div>}</div>;})}</div></div>; }
