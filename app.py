from flask import Flask, render_template, request, jsonify
from copy import deepcopy
import random
import secrets
import socket
import hashlib
import time

app = Flask(__name__)

WIN_LINES = [
    (0, 1, 2), (3, 4, 5), (6, 7, 8),
    (0, 3, 6), (1, 4, 7), (2, 5, 8),
    (0, 4, 8), (2, 4, 6)
]

# LAN rooms live in the host's Flask process. They are intentionally in-memory:
# restart the host server and active rooms are cleared.
ROOMS = {}
ROOM_TTL_SECONDS = 60 * 60 * 8


def winner(cells):
    for a, b, c in WIN_LINES:
        if cells[a] and cells[a] == cells[b] == cells[c]:
            return cells[a]
    if all(cells):
        return "D"
    return None


def board_status(boards):
    return [winner(board) for board in boards]


def macro_winner(statuses):
    for a, b, c in WIN_LINES:
        if statuses[a] in ("X", "O") and statuses[a] == statuses[b] == statuses[c]:
            return statuses[a]
    if all(s is not None for s in statuses):
        return "D"
    return None


def legal_moves(boards, statuses, next_board):
    if next_board is not None and statuses[next_board] is None:
        target_boards = [next_board]
    else:
        target_boards = [i for i, s in enumerate(statuses) if s is None]
    return [(bi, ci) for bi in target_boards for ci, cell in enumerate(boards[bi]) if cell is None]


def apply_move(boards, move, player):
    bi, ci = move
    new_boards = [b[:] for b in boards]
    new_boards[bi][ci] = player
    statuses = board_status(new_boards)
    next_board = ci if statuses[ci] is None else None
    return new_boards, statuses, next_board


def line_potential(cells, player):
    score = 0
    opponent = "O" if player == "X" else "X"
    for line in WIN_LINES:
        vals = [cells[i] for i in line]
        if opponent not in vals:
            score += {0: 0, 1: 2, 2: 12}.get(vals.count(player), 0)
    return score


def evaluate(boards, statuses, player):
    other = "O" if player == "X" else "X"
    result = macro_winner(statuses)
    if result == player:
        return 100000
    if result == other:
        return -100000
    if result == "D":
        return 0
    score = 0
    for bi, status in enumerate(statuses):
        if status == player:
            score += 180
        elif status == other:
            score -= 180
        elif status is None:
            score += line_potential(boards[bi], player) * 0.8
            score -= line_potential(boards[bi], other) * 0.8
    macro_cells = [s if s in ("X", "O") else None for s in statuses]
    score += line_potential(macro_cells, player) * 8
    score -= line_potential(macro_cells, other) * 8
    if statuses[4] == player:
        score += 25
    elif statuses[4] == other:
        score -= 25
    return score


def ordered_candidates(boards, statuses, next_board, player, limit=12):
    moves = legal_moves(boards, statuses, next_board)
    scored = []
    for move in moves:
        nb, ns, _ = apply_move(boards, move, player)
        scored.append((evaluate(nb, ns, player), move))
    scored.sort(reverse=True, key=lambda item: item[0])
    return [m for _, m in scored[:limit]] if len(scored) > limit else moves


def minimax(boards, statuses, next_board, player, depth, alpha, beta, maximizing_player):
    result = macro_winner(statuses)
    if result or depth == 0:
        if result == "O": return 100000 + depth
        if result == "X": return -100000 - depth
        if result == "D": return 0
        return evaluate(boards, statuses, "O")
    current = "O" if maximizing_player else "X"
    moves = ordered_candidates(boards, statuses, next_board, current, limit=8)
    if not moves:
        return evaluate(boards, statuses, "O")
    if maximizing_player:
        value = -float("inf")
        for move in moves:
            nb, ns, nn = apply_move(boards, move, current)
            value = max(value, minimax(nb, ns, nn, "X", depth - 1, alpha, beta, False))
            alpha = max(alpha, value)
            if beta <= alpha: break
        return value
    value = float("inf")
    for move in moves:
        nb, ns, nn = apply_move(boards, move, current)
        value = min(value, minimax(nb, ns, nn, "O", depth - 1, alpha, beta, True))
        beta = min(beta, value)
        if beta <= alpha: break
    return value


def choose_ai_move(boards, statuses, next_board, difficulty):
    moves = legal_moves(boards, statuses, next_board)
    if not moves: return None
    if difficulty == "Easy": return random.choice(moves)
    for move in moves:
        nb, ns, _ = apply_move(boards, move, "O")
        if macro_winner(ns) == "O": return move
    if difficulty == "Medium":
        scored = []
        for move in moves:
            nb, ns, _ = apply_move(boards, move, "O")
            score = evaluate(nb, ns, "O")
            if ns[move[1]] is None:
                for hm in legal_moves(nb, ns, move[1]):
                    _, hstatuses, _ = apply_move(nb, hm, "X")
                    if hstatuses[hm[0]] == "X":
                        score -= 35
                        break
            scored.append((score, move))
        scored.sort(reverse=True, key=lambda x: x[0])
        return random.choice(scored[:min(3, len(scored))])[1]
    best_move, best_score = moves[0], -float("inf")
    for move in ordered_candidates(boards, statuses, next_board, "O", limit=14):
        nb, ns, nn = apply_move(boards, move, "O")
        score = minimax(nb, ns, nn, "X", 2, -float("inf"), float("inf"), False)
        if score > best_score: best_score, best_move = score, move
    return best_move


def fresh_game():
    return {"boards": [[None] * 9 for _ in range(9)], "statuses": [None] * 9,
            "next_board": None, "current_player": "X", "game_over": False,
            "move_count": 0, "last_move": None, "winner": None}


def room_password_hash(password):
    return hashlib.sha256(password.encode("utf-8")).hexdigest() if password else None


def cleanup_rooms():
    cutoff = time.time() - ROOM_TTL_SECONDS
    for code in list(ROOMS):
        if ROOMS[code]["updated"] < cutoff:
            del ROOMS[code]


def get_lan_ip():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def public_room(room):
    return {"code": room["code"], "host": room["players"]["X"]["name"],
            "players": len(room["players"]), "locked": bool(room["password_hash"]),
            "status": "Waiting for player" if len(room["players"]) < 2 else "In game"}


def room_state(room):
    game = room["game"]
    return {"code": room["code"], "players": {mark: p["name"] for mark, p in room["players"].items()},
            "my_mark": None, **deepcopy(game)}


@app.route("/")
def index():
    return render_template("index.html")


@app.post("/api/ai-move")
def ai_move():
    data = request.get_json(force=True)
    boards, statuses = data.get("boards"), data.get("statuses")
    next_board, difficulty = data.get("next_board"), data.get("difficulty", "Medium")
    if not isinstance(boards, list) or len(boards) != 9 or any(not isinstance(b, list) or len(b) != 9 for b in boards):
        return jsonify({"error": "Invalid board data"}), 400
    if not isinstance(statuses, list) or len(statuses) != 9:
        return jsonify({"error": "Invalid board status"}), 400
    if difficulty not in ("Easy", "Medium", "Hard"): difficulty = "Medium"
    move = choose_ai_move(boards, statuses, next_board, difficulty)
    return jsonify({"move": None if move is None else {"board": move[0], "cell": move[1]}})


@app.get("/api/rooms")
def list_rooms():
    cleanup_rooms()
    return jsonify({"rooms": [public_room(r) for r in ROOMS.values() if len(r["players"]) < 2]})


@app.post("/api/rooms")
def create_room():
    cleanup_rooms()
    data = request.get_json(force=True)
    name = str(data.get("username", "")).strip()[:20]
    token = str(data.get("token", ""))
    password = str(data.get("password", ""))
    if not name or not token: return jsonify({"error": "Enter a username first."}), 400
    code = secrets.token_hex(3).upper()
    while code in ROOMS: code = secrets.token_hex(3).upper()
    room = {"code": code, "players": {"X": {"name": name, "token": token}},
            "password_hash": room_password_hash(password), "game": fresh_game(), "updated": time.time()}
    ROOMS[code] = room
    host = request.host.split(":")[0]
    port = request.environ.get("SERVER_PORT", "5000")
    lan_url = f"http://{get_lan_ip()}:{port}/?room={code}"
    return jsonify({"room": public_room(room), "mark": "X", "lan_url": lan_url, "local_url": f"http://{host}:{port}/?room={code}"})


@app.post("/api/rooms/<code>/join")
def join_room(code):
    cleanup_rooms()
    room = ROOMS.get(code.upper())
    data = request.get_json(force=True)
    name, token = str(data.get("username", "")).strip()[:20], str(data.get("token", ""))
    password = str(data.get("password", ""))
    if not room: return jsonify({"error": "Room not found. Ask the host to share the latest room link."}), 404
    if not name or not token: return jsonify({"error": "Enter a username first."}), 400
    existing = next((mark for mark, p in room["players"].items() if p["token"] == token), None)
    if existing:
        return jsonify({"room": room_state(room), "mark": existing})
    if room["password_hash"] and room["password_hash"] != room_password_hash(password):
        return jsonify({"error": "Incorrect room password."}), 403
    if len(room["players"]) >= 2: return jsonify({"error": "This room is already full."}), 409
    room["players"]["O"] = {"name": name, "token": token}
    room["updated"] = time.time()
    return jsonify({"room": room_state(room), "mark": "O"})


@app.get("/api/rooms/<code>")
def get_room(code):
    room = ROOMS.get(code.upper())
    if not room: return jsonify({"error": "Room no longer exists."}), 404
    token = request.args.get("token", "")
    mark = next((m for m, p in room["players"].items() if p["token"] == token), None)
    if not mark: return jsonify({"error": "You are not a member of this room."}), 403
    room["updated"] = time.time()
    state = room_state(room)
    state["my_mark"] = mark
    return jsonify(state)


@app.post("/api/rooms/<code>/move")
def room_move(code):
    room = ROOMS.get(code.upper())
    if not room: return jsonify({"error": "Room no longer exists."}), 404
    data = request.get_json(force=True)
    token, bi, ci = str(data.get("token", "")), data.get("board"), data.get("cell")
    mark = next((m for m, p in room["players"].items() if p["token"] == token), None)
    if not mark: return jsonify({"error": "You are not a member of this room."}), 403
    game = room["game"]
    if len(room["players"]) < 2: return jsonify({"error": "Waiting for the second player."}), 409
    if game["game_over"]: return jsonify({"error": "The game has finished."}), 409
    if mark != game["current_player"]: return jsonify({"error": "It is not your turn."}), 409
    if not isinstance(bi, int) or not isinstance(ci, int) or not (0 <= bi < 9 and 0 <= ci < 9):
        return jsonify({"error": "Invalid move."}), 400
    moves = legal_moves(game["boards"], game["statuses"], game["next_board"])
    if (bi, ci) not in moves: return jsonify({"error": "That cell is not available."}), 409
    boards, statuses, next_board = apply_move(game["boards"], (bi, ci), mark)
    result = macro_winner(statuses)
    game.update({"boards": boards, "statuses": statuses, "next_board": next_board,
                 "current_player": "O" if mark == "X" else "X", "game_over": bool(result),
                 "move_count": game["move_count"] + 1, "last_move": {"board": bi, "cell": ci}, "winner": result})
    room["updated"] = time.time()
    return jsonify({"ok": True})


@app.post("/api/rooms/<code>/new-game")
def room_new_game(code):
    room = ROOMS.get(code.upper())
    if not room: return jsonify({"error": "Room no longer exists."}), 404
    data = request.get_json(force=True)
    token = str(data.get("token", ""))
    if not any(p["token"] == token for p in room["players"].values()):
        return jsonify({"error": "You are not a member of this room."}), 403
    room["game"] = fresh_game()
    room["updated"] = time.time()
    return jsonify({"ok": True})


if __name__ == "__main__":
    # 0.0.0.0 allows other devices on the same Wi-Fi network to connect.
    app.run(host="0.0.0.0", port=5001, debug=False, threaded=True)
