const $ = (id) => document.getElementById(id);
const boardEl = $("superBoard"), messageEl = $("message"), hintEl = $("boardHint"), difficultyEl = $("difficulty");
const WIN_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
let username = "", mode = "", boards, statuses, nextBoard, currentPlayer, gameOver, moveCount, lastMove;
let aiThinking = false, aiTime = null, roomCode = null, myMark = null, roomToken = null, roomPoll = null, selectedRoom = null, lastRoomState = null;
const inviteCode = new URLSearchParams(location.search).get("room");

function token() { let t = localStorage.getItem("sttt-player-token"); if (!t) { t = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`); localStorage.setItem("sttt-player-token", t); } return t; }
function showOnly(id) { ["welcomeScreen", "gameScreen"].forEach(x => $(x).classList.toggle("hidden", x !== id)); }
function showMenuPanel(id) { ["modeMenu", "localMenu", "hostPanel", "joinPanel"].forEach(x => $(x).classList.toggle("hidden", x !== id)); $("menuMessage").textContent = ""; }
function startWelcome() { showOnly("welcomeScreen"); $("usernameForm").classList.remove("hidden"); ["modeMenu", "localMenu", "hostPanel", "joinPanel"].forEach(x => $(x).classList.add("hidden")); }
$("usernameForm").addEventListener("submit", e => { e.preventDefault(); username = $("username").value.trim(); if (!username) return; $("usernameForm").classList.add("hidden"); if (inviteCode) { selectedRoom = inviteCode.toUpperCase(); showMenuPanel("joinPanel"); $("roomList").innerHTML = '<p class="empty-state">Enter the room password if required, then join.</p>'; $("joinPasswordWrap").classList.remove("hidden"); $("joinPasswordWrap").querySelector("label").textContent = "Room password (leave blank if none)"; $("confirmJoin").textContent = "Join room"; } else showMenuPanel("modeMenu"); });
$("modeMenu").querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
  if (!username) { $("menuMessage").textContent = "Please enter your username first."; return; }
  const choice = button.dataset.mode;
  if (choice === "local") { showMenuPanel("localMenu"); return; }
  mode = choice; roomCode = null; startGame();
}));
$("localMenu").querySelectorAll("button").forEach(b => b.addEventListener("click", () => { if (b.id === "hostButton") showMenuPanel("hostPanel"); else if (b.id === "browseButton") { showMenuPanel("joinPanel"); loadRooms(); } else showMenuPanel("modeMenu"); }));
document.querySelectorAll(".back-local").forEach(b => b.addEventListener("click", () => showMenuPanel("localMenu")));

async function api(url, options = {}) { const response = await fetch(url, {headers: {"Content-Type":"application/json", ...(options.headers || {})}, ...options}); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || "Request failed"); return data; }
$("createRoomButton").addEventListener("click", async () => {
  try {
    const data = await api("/api/rooms", {method:"POST", body:JSON.stringify({username, token:token(), password:$("roomPassword").value})});
    roomCode = data.room.code; myMark = "X"; roomToken = token(); mode = "local";
    const invite = data.lan_url;
    $("inviteLink").value = invite; $("roomCode").textContent = roomCode; $("roomPlayers").textContent = `${username} · Waiting for opponent`;
    $("roomInfo").classList.remove("hidden"); $("menuMessage").textContent = ""; startGame();
  } catch (err) { $("menuMessage").textContent = err.message; }
});
async function loadRooms() {
  try {
    const data = await api("/api/rooms"); const list = $("roomList"); list.innerHTML = "";
    if (!data.rooms.length) { list.innerHTML = '<p class="empty-state">No open rooms found on this server yet. Ask a friend to host and share their room link.</p>'; return; }
    data.rooms.forEach(room => {
      const item = document.createElement("button"); item.className = "room-item"; item.innerHTML = `<span><strong></strong><small></small></span><span class="room-lock"></span>`;
      item.querySelector("strong").textContent = `${room.host}'s room`;
      item.querySelector("small").textContent = `Room ${room.code} · ${room.players}/2 players · ${room.status}`;
      item.querySelector(".room-lock").textContent = room.locked ? "🔒 Password" : "Open";
      item.addEventListener("click", () => { selectedRoom = room.code; list.querySelectorAll(".room-item").forEach(x => x.classList.remove("selected")); item.classList.add("selected"); $("joinPasswordWrap").classList.toggle("hidden", !room.locked); $("joinPassword").value = ""; if (!room.locked) joinSelectedRoom(); });
      list.appendChild(item);
    });
  } catch (err) { $("roomList").innerHTML = `<p class="empty-state">${escapeHtml(err.message)}. Open the host's shared room link to connect.</p>`; }
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
$("refreshRooms").addEventListener("click", loadRooms);
$("confirmJoin").addEventListener("click", joinSelectedRoom);
async function joinSelectedRoom() {
  if (!selectedRoom) return;
  try {
    const data = await api(`/api/rooms/${selectedRoom}/join`, {method:"POST", body:JSON.stringify({username, token:token(), password:$("joinPassword").value})});
    roomCode = selectedRoom; myMark = data.mark; roomToken = token(); mode = "local"; $("roomInfo").classList.remove("hidden");
    const base = `${location.origin}/?room=${roomCode}`; $("inviteLink").value = base; $("roomCode").textContent = roomCode; startGame();
  } catch (err) { $("menuMessage").textContent = err.message; }
}

function freshLocalGame() { boards = Array.from({length:9}, () => Array(9).fill(null)); statuses = Array(9).fill(null); nextBoard = null; currentPlayer = "X"; gameOver = false; moveCount = 0; lastMove = null; aiThinking = false; aiTime = null; }
function startGame() {
  showOnly("gameScreen"); $("roomInfo").classList.toggle("hidden", mode !== "local");
  $("difficultyLabel").classList.toggle("hidden", mode !== "ai"); difficultyEl.classList.toggle("hidden", mode !== "ai");
  $("aiMethodPanel").classList.toggle("hidden", mode !== "ai"); $("thinkTimeRow").classList.toggle("hidden", mode !== "ai");
  freshLocalGame();
  if (mode === "ai") { $("xName").textContent = username; $("oName").textContent = "AI"; $("xStatLabel").textContent = `${username}'s small boards`; $("oStatLabel").textContent = "AI small boards"; setMessage(`${username}, your turn — play X`); }
  else if (mode === "pass") { $("xName").textContent = username; $("oName").textContent = "Player 2"; $("xStatLabel").textContent = `${username}'s small boards`; $("oStatLabel").textContent = "Player 2 small boards"; setMessage(`${username}'s turn — play X`); }
  else { $("xName").textContent = username; $("oName").textContent = "Opponent"; $("xStatLabel").textContent = "X small boards"; $("oStatLabel").textContent = "O small boards"; setMessage("Connecting to room…"); syncRoom(); if (roomPoll) clearInterval(roomPoll); roomPoll = setInterval(syncRoom, 900); }
  render();
}
function winner(cells) { for (const [a,b,c] of WIN_LINES) if (cells[a] && cells[a] === cells[b] && cells[b] === cells[c]) return cells[a]; return cells.every(Boolean) ? "D" : null; }
function updateStatuses() { statuses = boards.map(winner); }
function macroWinner() { for (const [a,b,c] of WIN_LINES) if (statuses[a] && statuses[a] !== "D" && statuses[a] === statuses[b] && statuses[b] === statuses[c]) return statuses[a]; return statuses.every(s => s !== null) ? "D" : null; }
function legalBoardIndices() { if (nextBoard !== null && statuses[nextBoard] === null) return [nextBoard]; return statuses.map((s,i) => s === null ? i : -1).filter(i => i >= 0); }
function isMyTurn() { return mode === "ai" ? currentPlayer === "X" : mode === "pass" ? true : currentPlayer === myMark; }
function isLegal(bi, ci) { return !gameOver && !aiThinking && isMyTurn() && legalBoardIndices().includes(bi) && statuses[bi] === null && boards[bi][ci] === null; }
function setMessage(text) { messageEl.textContent = text; }
function render() {
  boardEl.innerHTML = ""; const allowed = legalBoardIndices();
  for (let bi=0; bi<9; bi++) {
    const mini = document.createElement("div"); mini.className = "mini-board"; mini.dataset.winner = statuses[bi] || "";
    if (!gameOver && allowed.includes(bi)) mini.classList.add("active"); else if (!gameOver && nextBoard === null && statuses[bi] === null) mini.classList.add("free-choice");
    if (statuses[bi]) mini.classList.add("claimed");
    for (let ci=0; ci<9; ci++) {
      const cell = document.createElement("button"); cell.className = "cell"; const value = boards[bi][ci]; cell.textContent = value || "";
      if (value) cell.classList.add(value.toLowerCase()); if (lastMove && lastMove.board === bi && lastMove.cell === ci) cell.classList.add("last-move");
      cell.disabled = !isLegal(bi,ci); cell.setAttribute("aria-label", `Board ${bi+1}, cell ${ci+1}${value ? ", "+value : ""}`); cell.addEventListener("click", () => playMove(bi,ci)); mini.appendChild(cell);
    }
    boardEl.appendChild(mini);
  }
  $("xWins").textContent = statuses.filter(s=>s==="X").length; $("oWins").textContent = statuses.filter(s=>s==="O").length; $("moves").textContent = moveCount; $("thinkTime").textContent = aiTime === null ? "—" : `${aiTime} ms`;
  if (nextBoard !== null && statuses[nextBoard] === null && !gameOver) hintEl.textContent = `Next move is restricted to small board ${nextBoard+1}.`; else hintEl.textContent = "Free choice: select any unfinished small board.";
}
function updateMethodText() { const d = difficultyEl.value; $("methodCopy").textContent = d === "Easy" ? "Easy uses random legal moves, while still following all game rules." : d === "Medium" ? "Medium scores moves using board wins, threats, and macro-board opportunities." : "Hard uses depth-limited Minimax with Alpha-Beta Pruning and heuristic evaluation."; }
function applyMove(bi,ci,player) {
  boards[bi][ci] = player; moveCount++; lastMove = {board:bi,cell:ci}; updateStatuses(); const overall = macroWinner();
  if (overall) { gameOver = true; setMessage(overall === "D" ? "It's a draw! Start a new game to play again." : `${player === "X" ? "X" : "O"} wins the Super Tic-Tac-Toe match! 🎉`); hintEl.textContent = "Game finished."; render(); return true; }
  nextBoard = statuses[ci] === null ? ci : null; currentPlayer = player === "X" ? "O" : "X"; render(); return false;
}
async function playMove(bi,ci) {
  if (!isLegal(bi,ci)) return;
  if (mode === "local") {
    try { await api(`/api/rooms/${roomCode}/move`, {method:"POST",body:JSON.stringify({token:roomToken,board:bi,cell:ci})}); await syncRoom(); }
    catch (err) { setMessage(err.message); }
    return;
  }
  const player = currentPlayer;
  if (applyMove(bi,ci,player)) return;
  if (mode === "pass") { setMessage(`${currentPlayer === "X" ? username : "Player 2"}'s turn — play ${currentPlayer}`); render(); return; }
  aiThinking = true; render(); setMessage("AI is thinking…"); const start = performance.now();
  try {
    const data = await api("/api/ai-move", {method:"POST",body:JSON.stringify({boards,statuses,next_board:nextBoard,difficulty:difficultyEl.value})});
    aiTime = Math.round(performance.now()-start); aiThinking = false;
    if (!data.move) { gameOver = true; setMessage("No legal moves remain."); render(); return; }
    if (applyMove(data.move.board,data.move.cell,"O")) return; setMessage(`${username}, your turn — play X`); render();
  } catch (err) { aiThinking = false; setMessage(`Could not contact the AI: ${err.message}`); render(); }
}
async function syncRoom() {
  if (!roomCode || !roomToken) return;
  try {
    const state = await api(`/api/rooms/${roomCode}?token=${encodeURIComponent(roomToken)}`); lastRoomState = state;
    boards = state.boards; statuses = state.statuses; nextBoard = state.next_board; currentPlayer = state.current_player; gameOver = state.game_over; moveCount = state.move_count; lastMove = state.last_move;
    const x = state.players.X || "Host", o = state.players.O || "Waiting for opponent"; $("xName").textContent = x; $("oName").textContent = o;
    $("roomPlayers").textContent = `${x} vs ${o}`; $("roomCode").textContent = roomCode;
    if (!state.players.O) setMessage("Waiting for another player to join. Share the invite link.");
    else if (gameOver) setMessage(state.winner === "D" ? "It's a draw!" : `${state.players[state.winner]} wins the match! 🎉`);
    else setMessage(currentPlayer === myMark ? `Your turn — play ${myMark}` : `${state.players[currentPlayer]}'s turn`);
    render();
  } catch (err) { setMessage(`${err.message} Reopen the room link or return to the menu.`); }
}
$("newGame").addEventListener("click", async () => {
  if (mode === "local") { try { await api(`/api/rooms/${roomCode}/new-game`, {method:"POST",body:JSON.stringify({token:roomToken})}); await syncRoom(); } catch(err) { setMessage(err.message); } }
  else { freshLocalGame(); render(); setMessage(mode === "ai" ? `${username}, your turn — play X` : `${username}'s turn — play X`); }
});
$("mainMenu").addEventListener("click", () => { if (roomPoll) clearInterval(roomPoll); roomPoll = null; roomCode = null; myMark = null; roomToken = null; selectedRoom = null; $("usernameForm").classList.add("hidden"); showOnly("welcomeScreen"); showMenuPanel("modeMenu"); });
$("copyInvite").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("inviteLink").value); $("copyInvite").textContent = "Copied!"; setTimeout(()=>$("copyInvite").textContent="Copy invite link",1500); } catch { $("inviteLink").select(); document.execCommand("copy"); } });
difficultyEl.addEventListener("change", updateMethodText);

// A shared invite URL keeps the player on the username-first welcome screen.
startWelcome();
if (inviteCode) { $("usernameForm").classList.remove("hidden"); }
