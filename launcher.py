import http.server
import socketserver
import webbrowser
import threading
import os
import sys
import time

# Resolve directory path dynamically (extracted temp dir for PyInstaller, or current file dir)
if getattr(sys, 'frozen', False):
    BASE_DIR = sys._MEIPASS
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Find an available port dynamically to prevent port collisions
def find_free_port():
    import socket
    s = socket.socket()
    s.bind(('', 0))
    port = s.getsockname()[1]
    s.close()
    return port

PORT = find_free_port()

class SafeHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        # Override directory parameter to point to base dir
        super().__init__(*args, directory=BASE_DIR, **kwargs)
        
    def log_message(self, format, *args):
        # Mute logging to stdout to keep console clean
        pass

def run_server():
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), SafeHTTPRequestHandler) as httpd:
        print(f"Serving local server on http://127.0.0.1:{PORT}")
        httpd.serve_forever()

if __name__ == "__main__":
    # Start server thread
    server_thread = threading.Thread(target=run_server, daemon=True)
    server_thread.start()
    
    # Give the server a small moment to bind
    time.sleep(0.5)
    
    # Open default browser
    url = f"http://127.0.0.1:{PORT}/index.html"
    print(f"Opening browser at: {url}")
    webbrowser.open(url)
    
    # Keep main thread alive
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("Shutting down launcher server...")
