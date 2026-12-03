# AETHER AI

Private single-user conversational assistant starter using FastAPI, Supabase Auth/Postgres, and an OpenAI-compatible chat-completions endpoint.

## Features in this starter

- Supabase email/password sign-in and account creation
- Conversation and message history
- User-editable personality settings
- Explicitly user-managed memories (no automatic memory extraction)
- Per-user database isolation through Supabase Row Level Security
- LLM credentials held only in server environment variables

## Environment

Required server variables:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `ALLOWED_USER_EMAIL` (the one email address allowed to use this private instance)
- `LLM_API_URL` (base URL ending before `/chat/completions`)
- `LLM_API_KEY`
- `LLM_MODEL`

The backend rejects every account except `ALLOWED_USER_EMAIL` and requires email confirmation. Set this value before opening the app. The Supabase publishable key is designed for client/server public use. Do not put a Supabase secret/service-role key in this app's browser environment.

## Run locally

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
export SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
export SUPABASE_PUBLISHABLE_KEY="YOUR_PUBLISHABLE_KEY"
export LLM_API_URL="YOUR_PROVIDER_BASE_URL/v1"
export LLM_API_KEY="YOUR_PROVIDER_KEY"
export LLM_MODEL="YOUR_MODEL_ID"
uvicorn main:app --reload
```

Open http://127.0.0.1:8000.

## Deploy

`render.yaml` defines a Free Ohio web service. Push this directory to a GitHub repository, then connect it to the Render `AI Creation Platform` project. Add the three LLM variables and Supabase publishable key as Render environment variables before expecting chat to work.

The Supabase schema is created separately in the connected project. The SQL enables RLS and owner-scoped policies for every app table.

## Current limitations

- No LLM provider has been selected or configured yet.
- This starter does not include streaming responses, file uploads, automatic memory extraction, or multi-factor authentication.
- Free Render instances may sleep; free-tier quotas and provider usage limits apply.
