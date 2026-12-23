"""Who is calling: verify the Clerk session token of each request.

Accounts live in Clerk (Google sign-in, email…). The front sends the session
token as `Authorization: Bearer <jwt>`, or the browser sends Clerk's
`__session` cookie. The token is an RS256 JWT signed by the Clerk instance;
its public keys come from the instance's JWKS endpoint, so no secret is
needed here.

The instance is found from its publishable key (pk_test_… / pk_live_…, which
encodes the Frontend API host), taken from, in order:
    CLERK_PUBLISHABLE_KEY or NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
    frontend/.env.local                 (NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY only)
    frontend/.clerk/.tmp/keyless.json   (Clerk's temporary keys in development)
"""
from __future__ import annotations

import base64
import json
import os
import threading

import jwt
from fastapi import HTTPException, Request

from . import library
from .config import ROOT

_lock = threading.Lock()
_jwks: jwt.PyJWKClient | None = None
_issuer: str | None = None
_seen: set[str] = set()

# Origins allowed to use a token (the `azp` claim): the front's own URLs.
AUTHORIZED_PARTIES = {
    o.strip() for o in os.environ.get(
        "STUDIO_AUTHORIZED_PARTIES", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()
}


def _publishable_key() -> str | None:
    for var in ("CLERK_PUBLISHABLE_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"):
        if os.environ.get(var):
            return os.environ[var]
    # The front's own env file: only the publishable key is read from it.
    try:
        for line in (ROOT / "frontend" / ".env.local").read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" and value.strip():
                return value.strip().strip("'\"")
    except OSError:
        pass
    keyless = ROOT / "frontend" / ".clerk" / ".tmp" / "keyless.json"
    try:
        return json.loads(keyless.read_text()).get("publishableKey")
    except (OSError, ValueError):
        return None


def issuer_from_key(pk: str) -> str:
    """pk_test_<base64("example.clerk.accounts.dev$")> -> https://example.clerk.accounts.dev"""
    try:
        enc = pk.split("_", 2)[2]
        host = base64.b64decode(enc + "=" * (-len(enc) % 4)).decode().rstrip("$")
    except (IndexError, ValueError, UnicodeDecodeError):
        raise ValueError("clé publique Clerk illisible")
    if not host or "/" in host:
        raise ValueError("clé publique Clerk illisible")
    return f"https://{host}"


def _client() -> tuple[jwt.PyJWKClient, str]:
    global _jwks, _issuer
    with _lock:
        pk = _publishable_key()
        if not pk:
            raise HTTPException(503, "Clerk n'est pas configuré (clé publique absente)")
        iss = issuer_from_key(pk)
        if _jwks is None or iss != _issuer:
            _issuer = iss
            _jwks = jwt.PyJWKClient(f"{iss}/.well-known/jwks.json", cache_keys=True, lifespan=3600)
        return _jwks, _issuer


def user_id(request: Request) -> str:
    """The Clerk user id (`sub`) of the request, or 401."""
    header = request.headers.get("authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else None
    if token is None and request.method in ("GET", "HEAD"):
        # The cookie only for reads: a write must carry the token explicitly (no CSRF).
        token = request.cookies.get("__session")
    if not token:
        raise HTTPException(401, "connexion requise")
    client, iss = _client()
    try:
        key = client.get_signing_key_from_jwt(token).key
        claims = jwt.decode(token, key, algorithms=["RS256"], issuer=iss, leeway=10,
                           options={"require": ["exp", "iat", "sub"]})
    except jwt.PyJWKClientError:
        raise HTTPException(503, "clés Clerk injoignables")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "session invalide ou expirée")
    azp = claims.get("azp")
    if azp and AUTHORIZED_PARTIES and azp not in AUTHORIZED_PARTIES:
        raise HTTPException(401, "origine non autorisée")
    uid = claims["sub"]
    if uid not in _seen:
        _seen.add(uid)
        given = library.first_user(uid)
        print(f"utilisateur connecté : {uid}"
              + (f" (premier compte : {len(given)} morceau(x) rattaché(s))" if given else ""), flush=True)
    return uid
