#!/bin/bash
# Move to the directory where this script is located
cd "$(dirname "$0")"

# Find a free port dynamically to prevent port collisions
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("", 0)); print(s.getsockname()[1]); s.close()' 2>/dev/null)
if [ -z "$PORT" ]; then
    PORT=8000
fi

# Start Python's built-in HTTP server in the background
python3 -m http.server "$PORT" >/dev/null 2>&1 &
SERVER_PID=$!

# Wait a brief moment for the server to bind
sleep 1

# Open the default web browser on macOS
open "http://127.0.0.1:$PORT/index.html"

echo "======================================================"
echo "🛡️  ELDEN RING Interactive Map Server is running! 🛡️"
echo "======================================================"
echo "Address: http://127.0.0.1:$PORT"
echo "Press [Ctrl + C] or close this Terminal window to stop the server."
echo "======================================================"

# Cleanup function to kill the background python server on window exit/termination
cleanup() {
    echo ""
    echo "Stopping server (PID: $SERVER_PID)..."
    kill "$SERVER_PID" 2>/dev/null
    exit 0
}
trap cleanup SIGINT SIGTERM

# Keep terminal session active while the server process runs
wait "$SERVER_PID"
