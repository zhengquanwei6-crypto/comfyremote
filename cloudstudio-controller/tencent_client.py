"""
Tencent Cloud API 3.0 client for Cloud Studio.

Implements TC3-HMAC-SHA256 signing and a thin async wrapper around the
public API endpoint at ``cloudstudio.tencentcloudapi.com``.

Reference: https://cloud.tencent.com/document/api/1039 (Cloud Studio) and
https://cloud.tencent.com/document/api/213/30654 (TC3-HMAC-SHA256 algo).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

TENCENT_HOST = "cloudstudio.tencentcloudapi.com"
TENCENT_SERVICE = "cloudstudio"
TENCENT_VERSION = "2023-05-08"
TENCENT_ALGORITHM = "TC3-HMAC-SHA256"


class TencentAPIError(Exception):
    """Raised when the Tencent Cloud API returns a non-empty ``Error`` block."""

    def __init__(
        self,
        code: str,
        message: str,
        request_id: Optional[str] = None,
        status_code: Optional[int] = None,
    ) -> None:
        self.code = code
        self.message = message
        self.request_id = request_id
        self.status_code = status_code
        super().__init__(f"[{code}] {message} (request_id={request_id})")


# ----------------------------- signing helpers -----------------------------


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sha256_hex(data: str) -> str:
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def build_authorization(
    *,
    secret_id: str,
    secret_key: str,
    action: str,
    payload_str: str,
    timestamp: int,
    host: str = TENCENT_HOST,
    service: str = TENCENT_SERVICE,
) -> str:
    """
    Build the ``Authorization`` header for a POST / JSON request.

    The payload must be the exact bytes (as a UTF-8 string) that will be
    transmitted — we hash it here, so any discrepancy with the actual body
    produces a ``SignatureDoesNotMatch`` error from the server.
    """
    # ---- 1. Canonical request -------------------------------------------------
    http_request_method = "POST"
    canonical_uri = "/"
    canonical_query_string = ""
    content_type = "application/json; charset=utf-8"
    # Canonical headers must be lowercase, in alphabetical order, each
    # terminated by a newline. The x-tc-action header value must also be
    # lowercased.
    canonical_headers = (
        f"content-type:{content_type}\n"
        f"host:{host}\n"
        f"x-tc-action:{action.lower()}\n"
    )
    signed_headers = "content-type;host;x-tc-action"
    hashed_payload = _sha256_hex(payload_str)

    canonical_request = (
        f"{http_request_method}\n"
        f"{canonical_uri}\n"
        f"{canonical_query_string}\n"
        f"{canonical_headers}\n"
        f"{signed_headers}\n"
        f"{hashed_payload}"
    )

    # ---- 2. String to sign ----------------------------------------------------
    date = datetime.fromtimestamp(timestamp, tz=timezone.utc).strftime("%Y-%m-%d")
    credential_scope = f"{date}/{service}/tc3_request"
    string_to_sign = (
        f"{TENCENT_ALGORITHM}\n"
        f"{timestamp}\n"
        f"{credential_scope}\n"
        f"{_sha256_hex(canonical_request)}"
    )

    # ---- 3. Derived signing key + signature ----------------------------------
    secret_date = _hmac(f"TC3{secret_key}".encode("utf-8"), date)
    secret_service = _hmac(secret_date, service)
    secret_signing = _hmac(secret_service, "tc3_request")
    signature = hmac.new(
        secret_signing, string_to_sign.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    return (
        f"{TENCENT_ALGORITHM} "
        f"Credential={secret_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, "
        f"Signature={signature}"
    )


# ----------------------------- HTTP wrapper --------------------------------


async def call_tencent_api(
    action: str,
    payload: Dict[str, Any],
    *,
    secret_id: Optional[str] = None,
    secret_key: Optional[str] = None,
    region: Optional[str] = None,
    version: str = TENCENT_VERSION,
    timeout: float = 15.0,
) -> Dict[str, Any]:
    """
    POST to the Tencent Cloud API endpoint and return the ``Response``
    block. Raises :class:`TencentAPIError` on API-level failures and lets
    ``httpx.HTTPError`` propagate on transport failures.
    """
    secret_id = secret_id or os.environ.get("TENCENT_SECRET_ID")
    secret_key = secret_key or os.environ.get("TENCENT_SECRET_KEY")
    region = region or os.environ.get("TENCENT_REGION")

    if not secret_id or not secret_key:
        raise TencentAPIError(
            code="MissingCredential",
            message="TENCENT_SECRET_ID / TENCENT_SECRET_KEY environment "
            "variables must both be set.",
        )

    # Compact JSON so the signed body matches the wire body byte-for-byte.
    # ensure_ascii=False lets non-ASCII characters go through as UTF-8
    # which matches the Content-Type charset we advertise.
    payload_str = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    timestamp = int(time.time())

    authorization = build_authorization(
        secret_id=secret_id,
        secret_key=secret_key,
        action=action,
        payload_str=payload_str,
        timestamp=timestamp,
    )

    headers = {
        "Authorization": authorization,
        "Content-Type": "application/json; charset=utf-8",
        "Host": TENCENT_HOST,
        "X-TC-Action": action,
        "X-TC-Version": version,
        "X-TC-Timestamp": str(timestamp),
    }
    if region:
        headers["X-TC-Region"] = region

    # Lazy import so the signer module stays usable (and unit-testable)
    # without httpx installed.
    import httpx

    url = f"https://{TENCENT_HOST}/"
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(
            url,
            content=payload_str.encode("utf-8"),
            headers=headers,
        )

    # Tencent always returns 200 for business-level errors too, encoded
    # inside the ``Response.Error`` block. Transport errors (5xx, DNS …)
    # come back as non-2xx.
    if resp.status_code >= 500:
        raise TencentAPIError(
            code="UpstreamError",
            message=f"Tencent endpoint returned HTTP {resp.status_code}: "
            f"{resp.text[:200]}",
            status_code=resp.status_code,
        )

    try:
        data = resp.json()
    except ValueError as e:
        raise TencentAPIError(
            code="InvalidResponse",
            message=f"Non-JSON response: {resp.text[:200]}",
            status_code=resp.status_code,
        ) from e

    response = data.get("Response", {})
    error = response.get("Error")
    if error:
        raise TencentAPIError(
            code=error.get("Code", "UnknownError"),
            message=error.get("Message", "Unknown error"),
            request_id=response.get("RequestId"),
            status_code=resp.status_code,
        )
    return response
