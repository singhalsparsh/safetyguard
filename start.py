import subprocess
import sys
import time
import threading

def run_process(command, name, cwd):
    print(f"🚀 Starting {name}...")
    process = subprocess.Popen(
        command, 
        shell=True, 
        cwd=cwd,
        stdout=subprocess.PIPE, 
        stderr=subprocess.STDOUT,
        text=True
    )
    
    # Read the output and print it with a prefix
    for line in iter(process.stdout.readline, ''):
        print(f"[{name}] {line.strip()}")
    
    process.wait()

if __name__ == "__main__":
    print("========================================")
    print("🛡️  SAFESIGHT: SYSTEM STARTUP")
    print("========================================")

    # 1. Start the Node.js WhatsApp Bridge
    bridge_thread = threading.Thread(
        target=run_process, 
        args=("node index.js", "BRIDGE", "./bridge")
    )
    bridge_thread.start()

    # Give the bridge 3 seconds to boot up before starting the server
    time.sleep(3)

    # 2. Start the Python FastAPI Server
    server_thread = threading.Thread(
        target=run_process, 
        args=("uvicorn server.main:app --reload --port 8000", "SERVER", "./")
    )
    server_thread.start()

    try:
        # Keep the main thread alive
        bridge_thread.join()
        server_thread.join()
    except KeyboardInterrupt:
        print("\n🛑 Shutting down SafeSight...")
        sys.exit(0)