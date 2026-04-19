"""
FastAPI control plane for Tencent Cloud Studio workspaces.

Endpoints
---------
- ``GET  /healthz``                              — liveness probe.
- ``GET  /workspaces``                           — list workspaces.
- ``POST /workspace/start``                      — start a workspace by SpaceKey.
- ``POST /workspace/stop``                       — stop a workspace by SpaceKey.
- ``POST /workspace/configure-comfyui-start-hook`` — install a post-start
  lifecycle hook that launches ComfyUI automatically on next boot.

All upstream calls are performed through :func:`tencent_client.call_tencent_api`
which handles TC3-HMAC-SHA256 signing, JSON encoding, and error wrapping.
"""

from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path
from typing import Any, Dict, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from tencent_client import TencentAPIError, call_tencent_api
from cs_net_client import (
    CSNetError,
    list_apps as _cs_list_apps,
    run_app as _cs_run_app,
    stop_app as _cs_stop_app,
    get_app as _cs_get_app,
    get_user_id as _cs_get_user_id,
)

load_dotenv()

APP_TOKEN = os.environ.get("APP_TOKEN", "").strip()

logging.basicConfig(
    # stdlib ``logging`` expects uppercase level names ("INFO"), but
    # callers / docker-compose often pass the canonical lowercase form.
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger("cloudstudio-controller")

app = FastAPI(
    title="Cloud Studio Controller",
    version="0.1.0",
    description=(
        "Thin FastAPI facade over Tencent Cloud Studio's OpenAPI "
        "(cloudstudio.tencentcloudapi.com, version 2023-05-08)."
    ),
)



# ----------------------------- auth dependency ----------------------------


def require_token(
    authorization: Optional[str] = Header(None),
    x_api_token: Optional[str] = Header(None),
) -> None:
    """
    Protect mutating + privileged endpoints with a shared-secret token.

    Accepts either ``Authorization: Bearer <token>`` or ``X-API-Token: <token>``.
    If ``APP_TOKEN`` is unset the service runs in "open" mode — fine for a
    LAN-only dev environment, but a warning is logged on every request.
    """
    if not APP_TOKEN:
        log.warning("APP_TOKEN is unset — auth is disabled!")
        return

    provided: Optional[str] = None
    if authorization:
        parts = authorization.split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            provided = parts[1].strip()
    if not provided and x_api_token:
        provided = x_api_token.strip()

    if not provided or not secrets.compare_digest(provided, APP_TOKEN):
        raise HTTPException(
            status_code=401,
            detail={"code": "Unauthorized", "message": "Invalid or missing token."},
        )


# ----------------------------- request models -----------------------------


class SpaceKeyBody(BaseModel):
    """Shared body for start/stop operations."""

    space_key: str = Field(
        ...,
        alias="SpaceKey",
        min_length=1,
        description="Cloud Studio workspace identifier (SpaceKey).",
    )

    model_config = {"populate_by_name": True}


class LiteAppIdBody(BaseModel):
    """Body for liteapp-specific operations (e.g. stop)."""

    lite_app_id: str = Field(
        ...,
        alias="liteAppId",
        min_length=1,
        description="Cloud Studio liteapp identifier.",
    )

    model_config = {"populate_by_name": True}


class ConfigureHookBody(BaseModel):
    """
    Configure a PostStart lifecycle hook for ComfyUI.

    ``command`` overrides the default launch command if provided; otherwise
    a sensible ComfyUI bootstrap (listen on all interfaces, port 8188,
    background via nohup) is installed.

    ``workdir`` lets callers choose a non-default ComfyUI install path.
    ``port`` adjusts the listen port when the default command is used.
    """

    space_key: str = Field(..., alias="SpaceKey", min_length=1)
    command: Optional[str] = Field(
        None,
        description="Full shell command to run on workspace start. "
        "Overrides the built-in default.",
    )
    workdir: str = Field(
        "/workspace/ComfyUI",
        description="Directory containing ComfyUI's main.py.",
    )
    port: int = Field(8188, ge=1, le=65535)

    model_config = {"populate_by_name": True}


# --------------------------------- helpers --------------------------------


def _raise_from(err: TencentAPIError) -> None:
    """Translate a TencentAPIError into an HTTPException with a useful body."""
    status = 502
    # Treat auth / quota problems as 4xx so clients don't retry blindly.
    if err.code in {"AuthFailure", "AuthFailure.SignatureFailure",
                    "AuthFailure.SignatureExpire", "MissingCredential"}:
        status = 401
    elif err.code.startswith("InvalidParameter") or err.code == "InvalidAction":
        status = 400
    elif err.code in {"ResourceNotFound", "ResourceNotFound.NotFound"}:
        status = 404
    raise HTTPException(
        status_code=status,
        detail={
            "code": err.code,
            "message": err.message,
            "requestId": err.request_id,
        },
    )


async def _call(action: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Log + call + translate errors uniformly."""
    log.info("Tencent API call: %s payload=%s", action, payload)
    try:
        res = await call_tencent_api(action, payload)
    except TencentAPIError as e:
        log.warning("Tencent API error on %s: %s", action, e)
        _raise_from(e)
        raise  # unreachable, keeps mypy happy
    log.info("Tencent API ok: %s requestId=%s", action, res.get("RequestId"))
    return res


# --------------------------------- routes ---------------------------------


PANEL_HTML = (Path(__file__).parent / "static" / "panel.html").read_text(
    encoding="utf-8"
)


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
async def panel_root() -> HTMLResponse:
    """Serve the mobile-friendly control panel at the root path."""
    return HTMLResponse(
        content=PANEL_HTML,
        headers={"Cache-Control": "no-store, must-revalidate"},
    )


@app.get("/panel", response_class=HTMLResponse, include_in_schema=False)
async def panel_alias() -> HTMLResponse:
    return HTMLResponse(
        content=PANEL_HTML,
        headers={"Cache-Control": "no-store, must-revalidate"},
    )


@app.get("/healthz")
async def healthz() -> Dict[str, str]:
    """Liveness probe — does not touch the upstream API."""
    return {"status": "ok"}


@app.get("/workspaces", dependencies=[Depends(require_token)])
async def list_workspaces() -> Dict[str, Any]:
    """
    List Cloud Studio workspaces for the authenticated account.

    Calls ``DescribeWorkspaces`` with an empty payload — Cloud Studio's
    ``2023-05-08`` version returns all workspaces in a single ``Data``
    array and doesn't accept pagination parameters.
    """
    return await _call("DescribeWorkspaces", {})


@app.post("/workspace/start", dependencies=[Depends(require_token)])
async def start_workspace(body: SpaceKeyBody) -> Dict[str, Any]:
    """
    Start (run) a workspace. Cloud Studio's action for "启动" is named
    ``RunWorkspace`` in the ``2023-05-08`` API — there is no
    ``StartWorkspace`` action despite the colloquial name.
    """
    return await _call(
        "RunWorkspace",
        {"SpaceKey": body.space_key},
    )


@app.post("/workspace/stop", dependencies=[Depends(require_token)])
async def stop_workspace(body: SpaceKeyBody) -> Dict[str, Any]:
    """Stop a workspace. Calls ``StopWorkspace``."""
    return await _call(
        "StopWorkspace",
        {"SpaceKey": body.space_key},
    )


@app.post(
    "/workspace/configure-comfyui-start-hook",
    dependencies=[Depends(require_token)],
)
async def configure_comfyui_start_hook(body: ConfigureHookBody) -> Dict[str, Any]:
    """
    Install a Start-phase lifecycle hook that auto-launches ComfyUI.

    Calls ``ModifyWorkspace`` with a ``Lifecycle.Start`` array of
    ``{Name, Command}`` entries. On the next workspace boot Cloud Studio
    runs each command in order; the default entry starts ComfyUI in the
    background with logs redirected to ``/tmp/comfyui.log``.

    Schema reference (Cloud Studio 2023-05-08):
        Lifecycle:
          Init    : list[{Name, Command}]  # first init only
          Start   : list[{Name, Command}]  # every boot
          Destroy : list[{Name, Command}]  # on stop
    """
    if body.command:
        command = body.command
    else:
        command = (
            f"cd {body.workdir} && "
            f"nohup python main.py --listen 0.0.0.0 --port {body.port} "
            f"> /tmp/comfyui.log 2>&1 &"
        )

    return await _call(
        "ModifyWorkspace",
        {
            "SpaceKey": body.space_key,
            "Lifecycle": {
                "Start": [
                    {"Name": "start-comfyui", "Command": command},
                ],
            },
        },
    )


# ─────────────────── cloudstudio.net apps (cookie-proxy) ───────────────────


def _get_session(x_cs_session: Optional[str] = Header(None)) -> str:
    """
    Extract the cloudstudio-session cookie value supplied by the panel.

    The panel sends it as ``X-CS-Session: <value>`` so the controller can
    proxy it to cloudstudio.net without being a same-origin cookie holder.
    """
    if not x_cs_session:
        raise HTTPException(
            status_code=400,
            detail={"code": "MissingSession", "message": "X-CS-Session header required."},
        )
    return x_cs_session.strip()


def _raise_cs(err: CSNetError) -> None:
    raise HTTPException(
        status_code=err.http_status,
        detail={"code": err.code, "message": err.message},
    )


@app.get("/apps", dependencies=[Depends(require_token)])
async def apps_list(
    session: str = Depends(_get_session),
    user_id: Optional[int] = Query(None, alias="userId"),
) -> Dict[str, Any]:
    """
    List cloudstudio.net applications (liteapps).

    Requires ``X-CS-Session`` header with the cloudstudio-session cookie.
    If ``userId`` is not provided, it will be auto-detected.
    """
    try:
        uid = user_id or await _cs_get_user_id(session)
        data = await _cs_list_apps(session, uid)
    except CSNetError as e:
        _raise_cs(e)
    return {"userId": uid, "apps": data}


@app.post("/apps/run", dependencies=[Depends(require_token)])
async def apps_run(
    body: SpaceKeyBody,
    session: str = Depends(_get_session),
) -> Dict[str, Any]:
    """Start a cloudstudio.net liteapp by forking a temp workspace."""
    try:
        temp_key = await _cs_run_app(session, body.space_key)
    except CSNetError as e:
        _raise_cs(e)
    return {"status": "ok", "spaceKey": body.space_key, "tempKey": temp_key, "action": "run"}


@app.post("/apps/stop", dependencies=[Depends(require_token)])
async def apps_stop(
    body: LiteAppIdBody,
    session: str = Depends(_get_session),
) -> Dict[str, Any]:
    """Stop a cloudstudio.net application by its liteAppId."""
    try:
        await _cs_stop_app(session, body.lite_app_id)
    except CSNetError as e:
        _raise_cs(e)
    return {"status": "ok", "liteAppId": body.lite_app_id, "action": "stop"}


@app.get("/apps/{lite_app_id}", dependencies=[Depends(require_token)])
async def apps_detail(
    lite_app_id: str,
    session: str = Depends(_get_session),
) -> Dict[str, Any]:
    """Get details for a single liteapp."""
    try:
        data = await _cs_get_app(session, lite_app_id)
    except CSNetError as e:
        _raise_cs(e)
    return data


# ----------------------- local dev runner --------------------------------

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8000")),
        reload=bool(os.environ.get("RELOAD")),
    )
