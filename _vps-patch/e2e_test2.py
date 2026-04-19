#!/usr/bin/env python3
import urllib.request, json, time, subprocess

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"

ip = subprocess.check_output(
    ["docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
     "comfyremote_cloudstudio"]
).decode().strip()
BASE = "http://" + ip + ":8000"
CS = "https://cloudstudio.net/api"

def api(method, path, body=None):
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(BASE + path, method=method, data=data)
    req.add_header("X-CS-Session", cookie)
    if data:
        req.add_header("Content-Type", "application/json")
    try:
        resp = urllib.request.urlopen(req)
        return resp.status, resp.read().decode()[:300]
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]

def cs_direct(method, path):
    req = urllib.request.Request(CS + path, method=method, data=b"" if method != "GET" else None)
    req.add_header("Cookie", "cloudstudio-session=" + cookie)
    try:
        resp = urllib.request.urlopen(req)
        return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())

app_id = "34809764002705408"
space_key = "1876c14363b64cf88315a21f7d6fc383"

# Check current status
print("=== CURRENT STATUS ===")
c, d = cs_direct("GET", "/liteapps/" + app_id)
if c == 200:
    print("spaceStatus:", d.get("data", {}).get("spaceStatus", "?"))

# Step 1: enableAutoStart only
print("\n=== STEP 1: enableAutoStart ===")
c, d = cs_direct("POST", "/liteapps/" + app_id + "/enableAutoStart")
print(c, d)

time.sleep(3)

# Check status after enableAutoStart
print("\n=== STATUS AFTER enableAutoStart ===")
c, d = cs_direct("GET", "/liteapps/" + app_id)
if c == 200:
    print("spaceStatus:", d.get("data", {}).get("spaceStatus", "?"))

# Step 2: also run workspace
print("\n=== STEP 2: PUT /workspace/run ===")
c, d = cs_direct("PUT", "/workspace/" + space_key + "/run")
print(c, d)

time.sleep(5)

# Check status after both
print("\n=== STATUS AFTER BOTH ===")
c, d = cs_direct("GET", "/liteapps/" + app_id)
if c == 200:
    print("spaceStatus:", d.get("data", {}).get("spaceStatus", "?"))
