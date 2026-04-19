#!/usr/bin/env python3
"""Check cookie validity and try different apps."""
import json, urllib.request

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"
CS = "https://cloudstudio.net/api"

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
        print(f"  {label}: HTTP {resp.status} code={result.get('code')} msg={result.get('msg','')[:120]}")
        return result
    except urllib.error.HTTPError as e:
        body_text = e.read().decode()[:200]
        print(f"  {label}: HTTP {e.code} body={body_text}")
        return {}

# 1. Check cookie still valid
print("=== COOKIE CHECK ===")
cs("GET", "/user/info", label="user/info")

# 2. Check quota/balance
print("\n=== CHECK BALANCE/QUOTA ===")
for path in ["/user/wallet", "/user/quota", "/billing/balance", "/workspace/quota"]:
    cs("GET", path, label=path)

# 3. Try forks with params matching the frontend JS
print("\n=== FORKS with frontend params ===")
space_key = "1876c14363b64cf88315a21f7d6fc383"
# The frontend sends: POST /workspace/{spaceKey}/forks?type=temp with data=params
# params might include things like specs, env etc
r = cs("POST", f"/workspace/{space_key}/forks?type=temp", body={"type": "temp"}, label="forks with type body")

# 4. Try another app
print("\n=== TRY DIFFERENT APP (Dify) ===")
dify_key = "9e61bea12166439d9be7806fad5ad49b"
r = cs("PUT", f"/workspace/{dify_key}/run", label="dify run")

# 5. Check workspace/status/list for any running
import time
time.sleep(3)
print("\n=== WORKSPACE STATUS LIST ===")
r = cs("GET", "/workspace/status/list", label="status/list")
if r.get("data"):
    for w in r["data"]:
        s = w.get("status", "")
        if isinstance(s, dict):
            s = s.get("status", "?")
        print(f"  {w.get('spaceKey','?')}: {s}")
