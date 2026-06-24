#!/usr/bin/env python3
"""Double-click this file to play the game (no terminal/admin needed).

It serves the current folder over http://localhost:8000 and opens your
browser. Leave the little Python window open while you play; close it to
stop the server.
"""
import http.server
import socketserver
import webbrowser
import os
import threading

PORT = 8000

# Serve from the folder this script lives in, wherever it's launched from.
os.chdir(os.path.dirname(os.path.abspath(__file__)))

Handler = http.server.SimpleHTTPRequestHandler
# Allow quick restarts without "address already in use".
socketserver.TCPServer.allow_reuse_address = True

url = f"http://localhost:{PORT}/index.html"

with socketserver.TCPServer(("", PORT), Handler) as httpd:
    print(f"Serving the game at {url}")
    print("Keep this window open while playing. Close it to stop.")
    # Open the browser a moment after the server is up.
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
