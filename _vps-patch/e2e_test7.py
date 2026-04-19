#!/usr/bin/env python3
"""Check temp workspace status and run it."""
import json, urllib.request, time

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"
CS = "https://cloudstudio.net/api"

app_id = "34809764002705408"
space_key = "1876c14363b64cf88315a21f7d6fc383"

def cs(method, path, body=None):
    url = CS + path
    data = json.dumps(body).encode() if body else (b"" if method != "GET" else None)
    req = urllib.request.Request(url, method=method, data=data)
    req.add_header("Cookie", "cloudstudio-session=" + cookie)
    if body:
        req.add_header("Content-Type", "application/json")
    resp = urllib.request.urlopen(req)
    return json.loads(resp.read())

# Step 1: Create temp fork
print("=== CREATE FORK ===")
r = cs("POST", f"/workspace/{space_key}/forks?type=temp", {"mode": "preview"})
temp_key = r.get("data")
print(f"  temp_key: {temp_key}")

# Step 2: Check workspace/status/list to see if temp appears
print("\n=== WORKSPACE STATUS LIST ===")
r = cs("GET", "/workspace/status/list")
for w in r.get("data", []):
    print(f"  {w.get('spaceKey','?')}: {w.get('status', '?')}")

# Step 3: Run the temp workspace explicitly
print(f"\n=== RUN temp workspace {temp_key} ===")
r = cs("PUT", f"/workspace/{temp_key}/run")
print(f"  code={r.get('code')}, msg={r.get('msg','')}")

time.sleep(5)

# Step 4: Check workspace status again
print("\n=== WORKSPACE STATUS LIST (after run) ===")
r = cs("GET", "/workspace/status/list")
for w in r.get("data", []):
    print(f"  {w.get('spaceKey','?')}: {w.get('status', '?')}")

# Step 5: Check liteapp status
print("\n=== LITEAPP STATUS ===")
r = cs("GET", f"/liteapps/{app_id}")
d = r.get("data", {})
print(f"  spaceStatus: {d.get('spaceStatus', '?')}")

# Step 6: Get workspace detail for the temp key
print(f"\n=== WORKSPACE DETAIL ({temp_key}) ===")
try:
    r = cs("GET", f"/workspace/{temp_key}")
    d = r.get("data", {})
    for k in ["spaceKey", "status", "connections"]:
        print(f"  {k}: {str(d.get(k, '?'))[:200]}")
except Exception as e:
    print(f"  Error: {e}")

# Cleanup
print("\n=== CLEANUP ===")
cs("POST", f"/liteapps/{app_id}/stopAndDisableAutoStart")
try:
    cs("PUT", f"/workspace/{temp_key}/stop?force=true")
except:
    pass
print("  Done")
