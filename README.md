# Super Tic-Tac-Toe

A browser-based Super Tic-Tac-Toe game with three ways to play :

- **Against AI** — Easy, Medium and Hard difficulty levels. The Hard AI uses Minimax with Alpha-Beta Pruning.
- **Pass n Play** — two people take turns on the same device.
- **Local Multiplayer** — host a password-protected or open room and play with another device on the same Wi-Fi network.

## Run locally

1. Install Python 3.10 or newer.
2. Open a terminal in this project folder.
3. Create and activate a virtual environment (recommended) :

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

4. Install dependencies :

   ```bash
   pip install -r requirements.txt
   ```

5. Start the server :

   ```bash
   python app.py
   ```

6. Open `http://127.0.0.1:5000` in your browser.

## Play with another device on the same Wi-Fi

1. On the host computer, run `python app.py` and open the game.
2. Choose a username, then **Local Multiplayer → Host a game**.
3. Optionally set a room password and create the room.
4. Copy and share the displayed invite link with the other player. Both devices must be on the same Wi-Fi network.
5. The other player opens the link, enters a username and the room password (if set), then joins.

The host computer must keep the Flask server running for the whole match. If macOS or Windows asks whether Python may accept incoming network connections, allow it on the Private/Local network. If another device cannot connect, check that both devices are on the same Wi-Fi and that the host computer's firewall permits incoming connections on port 5000.

Rooms are stored in memory on the host server and are cleared when the server stops. The room browser lists rooms hosted by the server the browser is currently connected to; it is not a network-wide automatic discovery service. Sharing the invite link is the simplest way to connect to a host.

## Tech stack

- Python and Flask
- HTML, CSS and JavaScript
- Minimax and Alpha-Beta Pruning for the Hard AI
