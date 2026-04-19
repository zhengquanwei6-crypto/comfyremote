#!/usr/bin/env python3
"""Test forks?type=temp as the actual run mechanism."""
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
    try:
        resp = urllib.request.urlopen(req)
        return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())

def app_status():
    c, r = cs("GET", f"/liteapps/{app_id}")
    s = r.get("data", {}).get("spaceStatus", "?")
    print(f"  liteapp status: {s}")
    return s

print("=== INITIAL STATUS ===")
app_status()

print("\n=== CALL forks?type=temp ===")
c, r = cs("POST", f"/workspace/{space_key}/forks?type=temp", body={})
print(f"  HTTP {c}, code={r.get('code')}, data={r.get('data')}")

print("\n=== CHECK STATUS (immediate) ===")
app_status()

for i in range(4):
    time.sleep(5)
    print(f"\n=== CHECK STATUS (+{(i+1)*5}s) ===")
    s = app_status()
    if s != "Stopped":
        break

# Stop it
print("\n=== STOP ===")
c, r = cs("POST", f"/liteapps/{app_id}/stopAndDisableAutoStart")
print(f"  HTTP {c}, code={r.get('code')}")
