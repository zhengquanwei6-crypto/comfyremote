#!/usr/bin/env python3
"""Test all possible start mechanisms for cloudstudio.net liteapps."""
import json, urllib.request, time

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"
CS = "https://cloudstudio.net/api"

# Use a small app for testing
app_id = "34809764002705408"       # ComfyUI 4.3 副本
space_key = "1876c14363b64cf88315a21f7d6fc383"

def cs(method, path, body=None, label=""):
    url = CS + path
    data = json.dumps(body).encode() if body else (b"" if method != "GET" else None)
    req = urllib.request.Request(url, method=method, data=data)
    req.add_header("Cookie", "cloudstudio-session=" + cookie)
    if body:
        req.add_header("Content-Type", "application/json")
    try:
        resp = urllib.request.urlopen(req)
        result = json.loads(resp.read())
        print(f"  {label}: HTTP {resp.status} code={result.get('code')} msg={result.get('msg','')[:80]}")
        return result
    except urllib.error.HTTPError as e:
        result = json.loads(e.read())
        print(f"  {label}: HTTP {e.code} code={result.get('code')} msg={result.get('msg','')[:80]}")
        return result

def check_status():
    r = cs("GET", f"/liteapps/{app_id}", label="status")
    d = r.get("data", {})
    print(f"  -> spaceStatus: {d.get('spaceStatus', '?')}")
    return d.get("spaceStatus", "?")

print("=== INITIAL STATUS ===")
check_status()

print("\n=== METHOD 1: enableAutoStart only ===")
cs("POST", f"/liteapps/{app_id}/enableAutoStart", label="enableAutoStart")
time.sleep(3)
s1 = check_status()

print("\n=== METHOD 2: PUT /workspace/run ===")
cs("PUT", f"/workspace/{space_key}/run", label="workspace/run")
time.sleep(5)
s2 = check_status()

print("\n=== METHOD 3: POST /workspace/forks?type=temp ===")
r = cs("POST", f"/workspace/{space_key}/forks?type=temp", body={}, label="forks/temp")
if r.get("code") == 0 and r.get("data"):
    temp_key = r["data"]
    print(f"  -> temp spaceKey: {temp_key}")
    time.sleep(5)
    check_status()
    # Clean up: stop the temp workspace
    cs("PUT", f"/workspace/{temp_key}/stop?force=true", label="stop temp")

print("\n=== METHOD 4: enableAutoStart + workspace/run ===")
cs("POST", f"/liteapps/{app_id}/enableAutoStart", label="enableAutoStart")
time.sleep(1)
cs("PUT", f"/workspace/{space_key}/run", label="workspace/run")
time.sleep(5)
s4 = check_status()

# Stop if anything started
if s4 in ("Running", "Starting"):
    print("\n=== CLEANUP: stopAndDisableAutoStart ===")
    cs("POST", f"/liteapps/{app_id}/stopAndDisableAutoStart", label="stop")
