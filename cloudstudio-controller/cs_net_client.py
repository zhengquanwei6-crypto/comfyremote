"""
Thin async client for the **cloudstudio.net** internal API.

Authentication is cookie-based (``cloudstudio-session``).  The cookie value
is passed in at call time so the server process itself is stateless — the
panel stores it in the user's browser localStorage and sends it per-request.

Discovered endpoints (reverse-engineered from the cloudstudio.net SPA bundle):

    GET  /api/liteapps?userId={uid}&pageNumber=0&pageSize=50&role=…&keyword=
    GET  /api/liteapps/{liteAppId}
    GET  /api/liteapps/tab
    PUT  /api/workspace/{spaceKey}/run
    PUT  /api/workspace/{spaceKey}/stop
    GET  /api/workspace/status/list
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

import httpx

log = logging.getLogger("cs-net-client")

CS_NET_BASE = "https://cloudstudio.net/api"
_TIMEOUT = 30.0


class CSNetError(Exception):
    """Raised when cloudstudio.net returns a non-success response."""

    def __init__(self, code: int, message: str, http_status: int = 502):
        self.code = code
        self.message = message
        self.http_status = http_status
        super().__init__(f"[{code}] {message}")


async def _request(
    method: str,
    path: str,
    session_cookie: str,
    *,
    params: Optional[Dict[str, Any]] = None,
    json_body: Optional[Dict[str, Any]] = None,
) -> Any:
    """Fire a request to cloudstudio.net and return the ``data`` field."""
    url = f"{CS_NET_BASE}{path}"
    cookies = {"cloudstudio-session": session_cookie}
    headers = {"Accept": "application/json"}

    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        resp = await client.request(
            method,
            url,
            params=params,
            json=json_body,
            cookies=cookies,
            headers=headers,
        )

    # 401 means the session cookie expired.
    if resp.status_code == 401:
        raise CSNetError(401, "Session expired — please refresh your cookie.", 401)

    body = resp.json()

    # cloudstudio.net wraps all responses:
    #   {"code": 0, "semanticization": "success", "msg": "Success", "data": …}
    code = body.get("code")
    if code is not None and code != 0:
        raise CSNetError(
            code,
            body.get("msg", "Unknown error"),
            http_status=502,
        )

    return body.get("data")


# ── public helpers ──────────────────────────────────────────────────────


async def get_user_id(session_cookie: str) -> int:
    """Derive the userId from the /api/user/info endpoint."""
    try:
        data = await _request("GET", "/user/info", session_cookie)
        if data and "id" in data:
            return data["id"]
    except Exception:
        pass
    # Fallback: try workspace/status/list
    try:
        data = await _request("GET", "/workspace/status/list", session_cookie)
        if data and len(data) > 0:
            return data[0]["owner"]["id"]
    except Exception:
        pass
    raise CSNetError(0, "Cannot determine userId.", http_status=502)


async def list_apps(
    session_cookie: str,
    user_id: int,
    *,
    page: int = 0,
    page_size: int = 50,
) -> Dict[str, Any]:
    """Return the paginated list of liteapps (applications)."""
    params = {
        "userId": user_id,
        "pageNumber": page,
        "pageSize": page_size,
        "role": "OWNER,EDITOR,VIEWER",
        "keyword": "",
    }
    return await _request("GET", "/liteapps", session_cookie, params=params)


async def get_app(session_cookie: str, lite_app_id: str) -> Dict[str, Any]:
    """Get details for a single liteapp."""
    return await _request("GET", f"/liteapps/{lite_app_id}", session_cookie)


async def run_app(session_cookie: str, space_key: str) -> Any:
    """Start a liteapp by forking a temp workspace from its spaceKey.

    This is the actual mechanism cloudstudio.net uses — it creates a
    temporary workspace from the liteapp template.  The ``mode`` param
    must be ``"preview"`` for the fork to succeed.
    """
    return await _request(
        "POST", f"/workspace/{space_key}/forks",
        session_cookie,
        params={"type": "temp"},
        json_body={"mode": "preview"},
    )


async def stop_app(session_cookie: str, lite_app_id: str) -> Any:
    """Stop a running liteapp by its liteAppId."""
    return await _request(
        "POST", f"/liteapps/{lite_app_id}/stopAndDisableAutoStart", session_cookie,
    )


async def list_workspaces(session_cookie: str) -> list:
    """Return all workspaces (legacy concept) for the user."""
    return await _request("GET", "/workspace/status/list", session_cookie)


async def get_tabs(session_cookie: str) -> Dict[str, Any]:
    """Return tab/role summary (includes app counts)."""
    return await _request("GET", "/liteapps/tab", session_cookie)
