from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
LLM_API_URL = os.getenv("LLM_API_URL", "").rstrip("/")
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_MODEL = os.getenv("LLM_MODEL", "")
IMAGE_API_URL = os.getenv("IMAGE_API_URL", "https://api.openai.com/v1").rstrip("/")
IMAGE_API_KEY = os.getenv("IMAGE_API_KEY", "")
IMAGE_MODEL = os.getenv("IMAGE_MODEL", "gpt-image-2")
LLM_FALLBACK1_API_URL = os.getenv("LLM_FALLBACK1_API_URL", "").rstrip("/")
LLM_FALLBACK1_API_KEY = os.getenv("LLM_FALLBACK1_API_KEY", "")
LLM_FALLBACK1_MODEL = os.getenv("LLM_FALLBACK1_MODEL", "")
LLM_FALLBACK2_API_URL = os.getenv("LLM_FALLBACK2_API_URL", "").rstrip("/")
LLM_FALLBACK2_API_KEY = os.getenv("LLM_FALLBACK2_API_KEY", "")
LLM_FALLBACK2_MODEL = os.getenv("LLM_FALLBACK2_MODEL", "")
CLOUDFLARE_ACCOUNT_ID = os.getenv("CLOUDFLARE_ACCOUNT_ID", "")
CLOUDFLARE_API_TOKEN = os.getenv("CLOUDFLARE_API_TOKEN", "")
CLOUDFLARE_IMAGE_MODEL = os.getenv("CLOUDFLARE_IMAGE_MODEL", "@cf/black-forest-labs/flux-1-schnell")
AI_HORDE_API_KEY = os.getenv("AI_HORDE_API_KEY", "")
AI_HORDE_MODEL = os.getenv("AI_HORDE_MODEL", "stable_diffusion")
ROLEPLAY_PERSONALITY_DEFAULT = {"tone": "creative", "verbosity": "balanced", "formality": "casual", "humor": "light", "creativity": 0.8, "custom_instructions": ""}

app = FastAPI(title="AETHER AI", version="0.1.0")
app.mount("/static", StaticFiles(directory="static"), name="static")

DEFAULT_PERSONALITY = {
    "tone": "friendly",
    "verbosity": "balanced",
    "formality": "balanced",
    "humor": "light",
    "creativity": 0.5,
    "custom_instructions": "",
}


class ConversationCreate(BaseModel):
    title: str = Field(default="New conversation", max_length=200)
    workspace: Literal["assistant", "roleplay"] = "assistant"


class ChatRequest(BaseModel):
    conversation_id: UUID
    message: str = Field(min_length=1, max_length=12000)


class PersonalityUpdate(BaseModel):
    settings: dict[str, Any]


class ImageGenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    size: Literal["1024x1024", "1536x1024", "1024x1536"] = "1024x1024"
    quality: Literal["low", "medium", "high"] = "medium"


class MemoryCreate(BaseModel):
    category: str = Field(default="general", max_length=80)
    content: str = Field(min_length=1, max_length=5000)


async def supabase_request(method: str, path: str, token: str, *, json: Any = None, params: dict | None = None, prefer: str = "return=representation") -> Any:
    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY:
        raise HTTPException(status_code=503, detail="Supabase is not configured on the server.")
    headers = {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Prefer": prefer,
    }
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.request(method, f"{SUPABASE_URL}{path}", headers=headers, json=json, params=params)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Supabase request timed out.")
    except httpx.RequestError:
        raise HTTPException(status_code=503, detail="Supabase is temporarily unreachable.")
    if response.status_code >= 400:
        try:
            detail = response.json().get("message") or response.json().get("msg") or "Database request failed."
        except Exception:
            detail = "Database request failed."
        raise HTTPException(status_code=response.status_code, detail=detail)
    if response.status_code == 204 or not response.content:
        return None
    return response.json()


async def authenticated_user(authorization: str | None) -> tuple[str, str]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Please sign in to access AETHER.")
    token = authorization.split(" ", 1)[1].strip()
    if not token or not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY:
        raise HTTPException(status_code=401, detail="Invalid or unavailable session.")
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Your session is invalid or expired. Please sign in again.")
    user = response.json()
    if user.get("is_anonymous") is not False:
        raise HTTPException(status_code=403, detail="Please sign in with an email and password.")
    return str(user["id"]), token


@app.get("/")
async def home():
    return FileResponse("static/index.html")


@app.get("/api/health")
async def health():
    return {"ok": True, "service": "aether-ai", "version": "0.1.0"}


@app.get("/api/config")
async def public_config():
    if not SUPABASE_URL or not SUPABASE_PUBLISHABLE_KEY:
        raise HTTPException(status_code=503, detail="Supabase configuration is incomplete.")
    return {"supabase_url": SUPABASE_URL, "supabase_publishable_key": SUPABASE_PUBLISHABLE_KEY}


@app.get("/api/conversations")
async def list_conversations(workspace: Literal["assistant", "roleplay"] = "assistant", authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    return await supabase_request(
        "GET", "/rest/v1/conversations", token,
        params={"select": "id,title,workspace,created_at,updated_at", "workspace": f"eq.{workspace}", "order": "updated_at.desc", "limit": "100"},
    )


@app.post("/api/conversations")
async def create_conversation(payload: ConversationCreate, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    rows = await supabase_request(
        "POST", "/rest/v1/conversations", token,
        json={"user_id": user_id, "title": payload.title, "workspace": payload.workspace},
    )
    return rows[0] if rows else None


@app.get("/api/conversations/{conversation_id}/messages")
async def list_messages(conversation_id: UUID, authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    return await supabase_request(
        "GET", "/rest/v1/messages", token,
        params={"select": "id,role,content,created_at", "conversation_id": f"eq.{conversation_id}", "order": "created_at.asc", "limit": "200"},
    )


@app.post("/api/chat")
async def chat(payload: ChatRequest, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    if not (LLM_API_URL and LLM_API_KEY and LLM_MODEL):
        raise HTTPException(status_code=503, detail="The language model provider is not configured yet.")

    conversations = await supabase_request(
        "GET", "/rest/v1/conversations", token,
        params={"select": "id,title,workspace", "id": f"eq.{payload.conversation_id}", "limit": "1"},
    )
    if not conversations:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    await supabase_request(
        "POST", "/rest/v1/messages", token,
        json={"conversation_id": str(payload.conversation_id), "user_id": user_id, "role": "user", "content": payload.message},
    )
    history = await supabase_request(
        "GET", "/rest/v1/messages", token,
        params={"select": "role,content", "conversation_id": f"eq.{payload.conversation_id}", "order": "created_at.asc", "limit": "40"},
    )
    workspace = conversations[0].get("workspace", "assistant")
    settings_table = "roleplay_personality_settings" if workspace == "roleplay" else "personality_settings"
    memories_table = "roleplay_memories" if workspace == "roleplay" else "memories"
    defaults = ROLEPLAY_PERSONALITY_DEFAULT if workspace == "roleplay" else DEFAULT_PERSONALITY
    settings_rows = await supabase_request(
        "GET", f"/rest/v1/{settings_table}", token,
        params={"select": "settings", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    memories = await supabase_request(
        "GET", f"/rest/v1/{memories_table}", token,
        params={"select": "category,content", "user_id": f"eq.{user_id}", "order": "created_at.desc", "limit": "30"},
    )
    settings = (settings_rows[0].get("settings") if settings_rows else None) or defaults
    memory_text = "\n".join(f"- ({m['category']}) {m['content']}" for m in memories)
    creativity = max(0.0, min(1.0, float(settings.get("creativity", 0.5))))
    preferences = (
        f"Tone: {settings.get('tone', 'friendly')}; "
        f"verbosity: {settings.get('verbosity', 'balanced')}; "
        f"formality: {settings.get('formality', 'balanced')}; "
        f"humor: {settings.get('humor', 'light')}; "
        f"creativity: {creativity:.2f}."
    )
    custom_instructions = str(settings.get("custom_instructions", "")).strip()[:4000]
    if workspace == "roleplay":
        system_prompt = (
            "You are AETHER Creative RP, a collaborative storytelling assistant. Maintain continuity, "
            "respect the user's fictional setting and character details, and distinguish fiction from "
            "real-world facts. Keep roleplay age-appropriate and do not produce sexualized content involving minors.\n"
            f"Roleplay preferences: {preferences}\n"
            f"Additional roleplay preferences: {custom_instructions or '(none)'}\n"
            f"User-approved roleplay memories:\n{memory_text or '(none)'}"
        )
    else:
        system_prompt = (
            "You are AETHER AI, a capable, adaptable personal assistant. Be direct, useful, accurate, "
            "and transparent about uncertainty. Protect privacy and never claim to remember information "
            "unless present in supplied context. Avoid arbitrary restrictions, unrequested moralizing, "
            "and generic disclaimers. Interpret requests in context and answer permitted parts fully. "
            "Follow applicable law, provider usage rules, and higher-priority safety requirements.\n"
            f"Response preferences: {preferences}\n"
            f"Additional user preferences: {custom_instructions or '(none)'}\n"
            f"User-approved saved memories:\n{memory_text or '(none)'}"
        )
    messages = [{"role": "system", "content": system_prompt}]
    messages.extend({"role": m["role"], "content": m["content"]} for m in history[-40:])

    providers = [
        (LLM_API_URL, LLM_API_KEY, LLM_MODEL, "primary"),
        (LLM_FALLBACK1_API_URL, LLM_FALLBACK1_API_KEY, LLM_FALLBACK1_MODEL, "fallback 1"),
        (LLM_FALLBACK2_API_URL, LLM_FALLBACK2_API_KEY, LLM_FALLBACK2_MODEL, "fallback 2"),
    ]
    configured = [(url, key, model, label) for url, key, model, label in providers if url and key and model]
    if not configured:
        raise HTTPException(status_code=503, detail="No language model provider is configured.")
    answer = None
    last_error = "No provider completed the request."
    for provider_url, provider_key, provider_model, provider_label in configured:
        try:
            async with httpx.AsyncClient(timeout=90) as client:
                response = await client.post(
                    f"{provider_url}/chat/completions",
                    headers={"Authorization": f"Bearer {provider_key}", "Content-Type": "application/json"},
                    json={"model": provider_model, "messages": messages, "temperature": creativity},
                )
            if response.status_code >= 400:
                last_error = f"{provider_label} returned HTTP {response.status_code}."
                continue
            candidate = response.json()["choices"][0]["message"]["content"]
            if not isinstance(candidate, str) or not candidate.strip():
                last_error = f"{provider_label} returned an empty response."
                continue
            answer = candidate
            break
        except httpx.TimeoutException:
            last_error = f"{provider_label} timed out."
        except (httpx.RequestError, ValueError, KeyError, IndexError, TypeError):
            last_error = f"{provider_label} was unreachable or returned an invalid response."
    if answer is None:
        raise HTTPException(status_code=502, detail=f"All configured language model providers failed. {last_error}")
    await supabase_request(
        "POST", "/rest/v1/messages", token,
        json={"conversation_id": str(payload.conversation_id), "user_id": user_id, "role": "assistant", "content": answer},
    )
    await supabase_request(
        "PATCH", "/rest/v1/conversations", token,
        params={"id": f"eq.{payload.conversation_id}"},
        json={"updated_at": datetime.now(timezone.utc).isoformat()},
    )
    return {"answer": answer}


@app.delete("/api/conversations/{conversation_id}/messages")
async def clear_conversation_messages(conversation_id: UUID, authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    await supabase_request(
        "DELETE", "/rest/v1/messages", token,
        params={"conversation_id": f"eq.{conversation_id}"},
        prefer="return=minimal",
    )
    return {"ok": True}


@app.delete("/api/messages/{message_id}")
async def delete_message(message_id: UUID, authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    await supabase_request("DELETE", "/rest/v1/messages", token, params={"id": f"eq.{message_id}"}, prefer="return=minimal")
    return {"ok": True}


@app.get("/api/roleplay/personality")
async def get_roleplay_personality(authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    rows = await supabase_request(
        "GET", "/rest/v1/roleplay_personality_settings", token,
        params={"select": "settings", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    return rows[0]["settings"] if rows else ROLEPLAY_PERSONALITY_DEFAULT


@app.put("/api/roleplay/personality")
async def save_roleplay_personality(payload: PersonalityUpdate, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    settings = {**ROLEPLAY_PERSONALITY_DEFAULT, **{k: v for k, v in payload.settings.items() if k in ROLEPLAY_PERSONALITY_DEFAULT}}
    try:
        creativity = float(settings.get("creativity", 0.8))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="Creativity must be a number between 0 and 1.")
    if not 0 <= creativity <= 1:
        raise HTTPException(status_code=422, detail="Creativity must be between 0 and 1.")
    for key, choices in {
        "tone": {"friendly", "professional", "calm", "direct", "curious", "creative"},
        "verbosity": {"concise", "balanced", "detailed"},
        "formality": {"casual", "balanced", "formal"},
        "humor": {"none", "light", "playful"},
    }.items():
        if not isinstance(settings[key], str) or settings[key] not in choices:
            raise HTTPException(status_code=422, detail=f"Invalid {key} setting.")
    if not isinstance(settings.get("custom_instructions"), str):
        raise HTTPException(status_code=422, detail="Custom instructions must be text.")
    settings["creativity"] = creativity
    settings["custom_instructions"] = settings["custom_instructions"][:4000]
    rows = await supabase_request(
        "POST", "/rest/v1/roleplay_personality_settings", token,
        json={"user_id": user_id, "settings": settings, "updated_at": datetime.now(timezone.utc).isoformat()},
        params={"on_conflict": "user_id"},
        prefer="resolution=merge-duplicates,return=representation",
    )
    return rows[0]["settings"] if rows else settings


@app.get("/api/roleplay/memories")
async def list_roleplay_memories(authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    return await supabase_request(
        "GET", "/rest/v1/roleplay_memories", token,
        params={"select": "id,category,content,created_at", "order": "created_at.desc", "limit": "100"},
    )


@app.post("/api/roleplay/memories")
async def add_roleplay_memory(payload: MemoryCreate, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    rows = await supabase_request(
        "POST", "/rest/v1/roleplay_memories", token,
        json={"user_id": user_id, "category": payload.category, "content": payload.content},
    )
    return rows[0] if rows else None


@app.delete("/api/roleplay/memories/{memory_id}")
async def delete_roleplay_memory(memory_id: UUID, authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    await supabase_request("DELETE", "/rest/v1/roleplay_memories", token, params={"id": f"eq.{memory_id}"}, prefer="return=minimal")
    return {"ok": True}


@app.post("/api/images/generate")
async def generate_image(payload: ImageGenerateRequest, authorization: str | None = Header(default=None)):
    await authenticated_user(authorization)
    if not IMAGE_API_KEY:
        raise HTTPException(status_code=503, detail="Image generation is not configured on the server yet.")
    prompt = payload.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=422, detail="Enter a prompt before generating an image.")
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            response = await client.post(
                f"{IMAGE_API_URL}/images/generations",
                headers={"Authorization": f"Bearer {IMAGE_API_KEY}", "Content-Type": "application/json"},
                json={
                    "model": IMAGE_MODEL,
                    "prompt": prompt,
                    "size": payload.size,
                    "quality": payload.quality,
                    "n": 1,
                },
            )
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Image generation timed out. Please try again.")
    except httpx.RequestError:
        raise HTTPException(status_code=503, detail="The image provider is temporarily unreachable.")
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail="The image provider could not complete the request. Check provider settings or prompt.")
    try:
        image_data = response.json()["data"][0]
        if image_data.get("b64_json"):
            image_result = {"data_url": f"data:image/png;base64,{image_data['b64_json']}"}
        elif isinstance(image_data.get("url"), str) and image_data["url"].startswith("https://"):
            image_result = {"url": image_data["url"]}
        else:
            raise ValueError("No supported image output")
    except (ValueError, KeyError, IndexError, TypeError):
        raise HTTPException(status_code=502, detail="The image provider returned an unexpected response.")
    return {"images": [image_result], "model": IMAGE_MODEL}


@app.get("/api/personality")
async def get_personality(authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    rows = await supabase_request(
        "GET", "/rest/v1/personality_settings", token,
        params={"select": "settings", "user_id": f"eq.{user_id}", "limit": "1"},
    )
    return rows[0]["settings"] if rows else DEFAULT_PERSONALITY


@app.put("/api/personality")
async def save_personality(payload: PersonalityUpdate, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    allowed = {key: value for key, value in payload.settings.items() if key in DEFAULT_PERSONALITY}
    settings = {**DEFAULT_PERSONALITY, **allowed}
    try:
        creativity = float(settings.get("creativity", 0.5))
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="Creativity must be a number between 0 and 1.")
    if not 0 <= creativity <= 1:
        raise HTTPException(status_code=422, detail="Creativity must be between 0 and 1.")
    for key, choices in {
        "tone": {"friendly", "professional", "calm", "direct", "curious"},
        "verbosity": {"concise", "balanced", "detailed"},
        "formality": {"casual", "balanced", "formal"},
        "humor": {"none", "light", "playful"},
    }.items():
        if not isinstance(settings[key], str) or settings[key] not in choices:
            raise HTTPException(status_code=422, detail=f"Invalid {key} setting.")
    if not isinstance(settings.get("custom_instructions"), str):
        raise HTTPException(status_code=422, detail="Custom instructions must be text.")
    settings["creativity"] = creativity
    settings["custom_instructions"] = settings["custom_instructions"][:4000]
    rows = await supabase_request(
        "POST", "/rest/v1/personality_settings", token,
        json={"user_id": user_id, "settings": settings, "updated_at": datetime.now(timezone.utc).isoformat()},
        params={"on_conflict": "user_id"},
        prefer="resolution=merge-duplicates,return=representation",
    )
    return rows[0]["settings"] if rows else settings


@app.get("/api/memories")
async def list_memories(authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    return await supabase_request(
        "GET", "/rest/v1/memories", token,
        params={"select": "id,category,content,created_at", "order": "created_at.desc", "limit": "100"},
    )


@app.post("/api/memories")
async def add_memory(payload: MemoryCreate, authorization: str | None = Header(default=None)):
    user_id, token = await authenticated_user(authorization)
    rows = await supabase_request(
        "POST", "/rest/v1/memories", token,
        json={"user_id": user_id, "category": payload.category, "content": payload.content},
    )
    return rows[0] if rows else None


@app.delete("/api/memories/{memory_id}")
async def delete_memory(memory_id: UUID, authorization: str | None = Header(default=None)):
    _, token = await authenticated_user(authorization)
    await supabase_request("DELETE", "/rest/v1/memories", token, params={"id": f"eq.{memory_id}"})
    return {"ok": True}
