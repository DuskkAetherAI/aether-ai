# AETHER AI

Conversational assistant using FastAPI, Supabase email/password Auth and Postgres, configurable OpenAI-compatible text providers, and a separate Creative RP workspace.

## Features in this starter

- Email/password sign-in and account registration
- Conversation and message history
- User-editable main assistant personality settings
- Separate Creative RP conversations, personality settings, and persistent memories
- Message deletion and clear-current-conversation controls
- Groq primary with Cloudflare Workers AI and OpenRouter fallback configuration slots
- Explicitly user-managed memories (no automatic memory extraction)
- Per-user database isolation through Supabase Row Level Security
- LLM and image-generation credentials held only in server environment variables
- Authenticated Image Studio with square, landscape, and portrait output options

## Environment

Required server variables:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `GROQ_API_URL`, `GROQ_API_KEY`, `GROQ_MODEL` (primary; default model `openai/gpt-oss-20b`; legacy `LLM_*` variables remain supported)
- `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and optional `LLM_FALLBACK1_API_URL`, `LLM_FALLBACK1_MODEL` (Cloudflare Workers AI; default model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`; URL is derived from account ID when omitted)
- `LLM_FALLBACK2_API_URL`, `LLM_FALLBACK2_API_KEY`, `LLM_FALLBACK2_MODEL` (OpenRouter; default router `openrouter/free`)
- `IMAGE_API_URL` (defaults to `https://api.openai.com/v1`)
- `IMAGE_API_KEY` (server-side secret for an image provider)
- `IMAGE_MODEL` (defaults to `gpt-image-2`)

Enable email/password authentication in Supabase Authentication settings. Keep email confirmation enabled for public registration, and configure the allowed redirect URL to include the Render app URL. Each user signs in with their own account; database Row Level Security isolates conversations, messages, memories, and personality settings by authenticated user ID. Anyone can reach the public Render URL, but they must authenticate to access app data. The Supabase publishable key is designed for client/server public use. Never put a Supabase secret/service-role key in browser code.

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
export IMAGE_API_URL="https://api.openai.com/v1"
export IMAGE_API_KEY="YOUR_IMAGE_PROVIDER_KEY"
export IMAGE_MODEL="gpt-image-2"
uvicorn main:app --reload
```

Open http://127.0.0.1:8000.

## Deploy

`render.yaml` defines a Free Ohio web service. Push this directory to a GitHub repository, then connect it to the Render `AI Creation Platform` project. Enable email/password sign-in in Supabase and keep email confirmation enabled. Add the Supabase publishable key and LLM variables as Render environment variables before expecting chat to work.

The Supabase schema is created separately in the connected project. The SQL enables RLS and owner-scoped policies for every app table. Creative RP uses separate `roleplay_memories` and `roleplay_personality_settings` tables and a `workspace` discriminator on conversations.

## Response behavior

AETHER's system prompt is designed to avoid unnecessary refusals, generic disclaimers, and unrequested moralizing. It asks the selected model to interpret requests in context, answer allowed portions fully, and explain specific limitations briefly when a request cannot be fulfilled. Actual behavior still depends on the selected model, provider policies, applicable law, and higher-priority safety requirements. This configuration cannot remove provider-enforced restrictions.

## Current limitations

- Provider environment slots are defined, but provider credentials and model IDs still need to be entered by the authorized account operator. Text failover is active when each provider's URL, key, and model are configured.
- Image Studio now tries Cloudflare Workers AI FLUX.1 Schnell first and AI Horde second. AI Horde requests are explicitly SFW (`nsfw: false`, `censor_nsfw: true`). Cloudflare FLUX.1 Schnell accepts prompt and steps; its adapter maps quality to steps, while exact aspect-ratio selection is available only on the AI Horde fallback. Configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and an AI Horde key to enable the providers.
- This starter does not include streaming responses, file uploads, automatic memory extraction, or multi-factor authentication.
- Free Render instances may sleep; free-tier quotas and provider usage limits apply.
