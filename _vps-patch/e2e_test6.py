#!/usr/bin/env python3
"""Test forks?type=temp with various param combinations."""
import json, urllib.request, time

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"
CS = "https://cloudstudio.net/api"

app_id = "34809764002705408"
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
        print(f"  {label}: HTTP {resp.status} code={result.get('code')} data={str(result.get('data',''))[:200]}")
        return result
    except urllib.error.HTTPError as e:
        result = json.loads(e.read())
        print(f"  {label}: HTTP {e.code} code={result.get('code')} msg={result.get('msg','')[:200]}")
        return result

# Try different param combinations for forks?type=temp
tests = [
    ("empty body", {}),
    ("mode preview", {"mode": "preview"}),
    ("mode preview + workspace", {"mode": "preview", "workspace": {}}),
    ("mode edit", {"mode": "edit"}),
    ("mode run", {"mode": "run"}),
    ("workspace specs", {"workspace": {"specs": "STANDARD"}}),
]

for label, params in tests:
    print(f"\n=== forks?type=temp ({label}) ===")
    r = cs("POST", f"/workspace/{space_key}/forks?type=temp", body=params, label=label)
    if r.get("code") == 0 and r.get("data"):
        temp = r["data"]
        print(f"  SUCCESS! temp spaceKey = {temp}")
        # check status
        time.sleep(3)
        c2, r2 = cs("GET", f"/liteapps/{app_id}", label="status")
        if r2.get("data"):
            print(f"  spaceStatus = {r2['data'].get('spaceStatus','?')}")
        # stop temp
        cs("PUT", f"/workspace/{temp}/stop?force=true", label="stop temp")
        cs("POST", f"/liteapps/{app_id}/stopAndDisableAutoStart", label="stop liteapp")
        break

# Also try the liteapp fork endpoint (different from workspace forks)
print("\n=== POST /liteapps/{id}/fork ===")
cs("POST", f"/liteapps/{app_id}/fork", body={}, label="liteapp fork")
