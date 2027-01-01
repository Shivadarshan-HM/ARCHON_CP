from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.services.documentation_store import DocumentationStore
from app.services.github_oauth import (
    GitHubOAuthConfigError,
    GitHubOAuthError,
    complete_oauth_callback,
    create_oauth_authorization,
)

router = APIRouter(prefix="/api/github/oauth", tags=["github-oauth"])
_store = DocumentationStore.from_settings(get_settings())


class GitHubOAuthAuthorizeRequest(BaseModel):
    include_private_repos: bool = True


class GitHubOAuthAuthorizeResponse(BaseModel):
    authorize_url: str
    state: str


class GitHubOAuthCallbackRequest(BaseModel):
    code: str
    state: str


class GitHubOAuthStatusResponse(BaseModel):
    connected: bool
    configured: bool
    encryption_configured: bool
    github_login: str | None = None
    scope: str | None = None


@router.get("/status", response_model=GitHubOAuthStatusResponse)
def github_oauth_status(
    user: UserContext = Depends(get_current_user),
) -> GitHubOAuthStatusResponse:
    settings = get_settings()
    record = _store.get_github_token(user.id)
    return GitHubOAuthStatusResponse(
        connected=record is not None,
        configured=bool(settings.github_oauth_client_id.strip() and settings.github_oauth_client_secret.strip()),
        encryption_configured=bool(settings.github_token_encryption_key.strip()),
        github_login=record.get("github_login") if record else None,
        scope=record.get("scope") if record else None,
    )


@router.post("/authorize", response_model=GitHubOAuthAuthorizeResponse)
def github_oauth_authorize(
    request: GitHubOAuthAuthorizeRequest | None = None,
    user: UserContext = Depends(get_current_user),
) -> GitHubOAuthAuthorizeResponse:
    settings = get_settings()
    include_private = True if request is None else request.include_private_repos
    try:
        authorize_url, state = create_oauth_authorization(
            user_id=user.id,
            store=_store,
            settings=settings,
            include_private_repos=include_private,
        )
    except GitHubOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return GitHubOAuthAuthorizeResponse(authorize_url=authorize_url, state=state)


@router.post("/callback")
def github_oauth_callback_post(
    payload: GitHubOAuthCallbackRequest,
    user: UserContext = Depends(get_current_user),
) -> dict[str, object]:
    settings = get_settings()
    try:
        return complete_oauth_callback(
            code=payload.code,
            state=payload.state,
            user_id=user.id,
            store=_store,
            settings=settings,
        )
    except GitHubOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/callback")
def github_oauth_callback(
    code: str = Query(min_length=1),
    state: str = Query(min_length=1),
    user: UserContext = Depends(get_current_user),
) -> dict[str, object]:
    settings = get_settings()
    try:
        return complete_oauth_callback(
            code=code,
            state=state,
            user_id=user.id,
            store=_store,
            settings=settings,
        )
    except GitHubOAuthConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/disconnect")
def github_oauth_disconnect(
    user: UserContext = Depends(get_current_user),
) -> dict[str, bool]:
    deleted = _store.delete_github_token(user.id)
    return {"disconnected": True, "token_removed": deleted}
