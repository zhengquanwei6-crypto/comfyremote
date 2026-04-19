#!/usr/bin/env python3
"""Test run via our updated API (which now sends mode=preview)."""
import json, urllib.request, time, subprocess

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"
CS = "https://cloudstudio.net/api"

ip = subprocess.check_output(
    ["docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
     "comfyremote_cloudstudio"]
).decode().strip()
BASE = "http://" + ip + ":8000"

app_id = "34809764002705408"
space_key = "1876c14363b64cf88315a21f7d6fc383"

def our_api(method, path, body=None):
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(BASE + path, method=method, data=data)
    req.add_header("X-CS-Session", cookie)
    if data:
        req.add_header("Content-Type", "application/json")
    try:
        resp = urllib.request.urlopen(req)
        return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())

def cs_status():
    req = urllib.request.Request(CS + "/liteapps/" + app_id)
    req.add_header("Cookie", "cloudstudio-session=" + cookie)
    r = json.loads(urllib.request.urlopen(req).read())
    s = r.get("data", {}).get("spaceStatus", "?")
    print(f"  liteapp status: {s}")
    return s

print("=== INITIAL STATUS ===")
cs_status()

print("\n=== RUN via our API ===")
c, d = our_api("POST", "/apps/run", {"SpaceKey": space_key})
print(f"  HTTP {c}: {json.dumps(d)[:200]}")

for i in range(4):
    time.sleep(5)
    print(f"\n=== STATUS (+{(i+1)*5}s) ===")
    s = cs_status()
    if s != "Stopped":
        print("  *** App is starting! ***")
        break

print("\n=== STOP ===")
c, d = our_api("POST", "/apps/stop", {"liteAppId": app_id})
print(f"  HTTP {c}: {json.dumps(d)[:200]}")
