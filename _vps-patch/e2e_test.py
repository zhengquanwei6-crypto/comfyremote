#!/usr/bin/env python3
import urllib.request, json, time, subprocess

cookie = "110b184b-8e49-487b-ac31-e005c2001d7e.c26462df-877d-44bb-830a-0bfa54728cce.2ecef21e-51f8-4ce4-91d4-340d1277407f"

ip = subprocess.check_output(
    ["docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
     "comfyremote_cloudstudio"]
).decode().strip()
BASE = "http://" + ip + ":8000"
print("Container IP:", ip)

def call(method, path, body=None):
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

app_id = "34481758693138432"  # ComfyUI 4.3

print("=== RUN ===")
c, d = call("POST", "/apps/run", {"liteAppId": app_id})
print(c, d)

time.sleep(5)

print("=== STOP ===")
c, d = call("POST", "/apps/stop", {"liteAppId": app_id})
print(c, d)
