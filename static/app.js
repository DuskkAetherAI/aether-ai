import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.95.0';

const $ = (id) => document.getElementById(id);
let supabase;
let activeConversation = null;
let activePanel = 'chat';
let conversations = [];

async function init() {
  const configResponse = await fetch('/api/config');
  if (!configResponse.ok) throw new Error('The app is not configured yet.');
  const config = await configResponse.json();
  supabase = createClient(config.supabase_url, config.supabase_publishable_key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  wireEvents();
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user && !session.user.is_anonymous) {
    await enterApp(session);
  } else {
    if (session?.user?.is_anonymous) await supabase.auth.signOut();
    showAuth();
  }
}

let authMode = 'signin';

function showAuth(message = '') {
  $('app').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
  $('auth-status').textContent = message;
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  $('auth-title').textContent = signup ? 'Create your account' : 'Welcome back';
  $('auth-submit').textContent = signup ? 'Create account' : 'Sign in';
  $('auth-mode-toggle').textContent = signup ? 'Already have an account? Sign in' : 'New to AETHER? Create an account';
  $('auth-hint').textContent = signup
    ? 'Use an email address you can access. You may need to confirm it before signing in.'
    : 'Sign in to access your conversations, memories, and preferences.';
  $('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  $('auth-status').textContent = '';
}

function toggleAuthMode() {
  setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
}

async function submitAuth(event) {
  event.preventDefault();
  const email = $('auth-email').value.trim().toLowerCase();
  const password = $('auth-password').value;
  $('auth-submit').disabled = true;
  $('auth-status').textContent = authMode === 'signup' ? 'Creating account…' : 'Signing in…';
  try {
    if (authMode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin }
      });
      if (error) throw error;
      if (data.session?.user && !data.session.user.is_anonymous) {
        await enterApp(data.session);
      } else {
        $('auth-status').textContent = 'Account created. Check your email for a confirmation link, then sign in.';
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data.session?.user || data.session.user.is_anonymous) throw new Error('A regular email account is required.');
      await enterApp(data.session);
    }
  } catch (error) {
    $('auth-status').textContent = error.message || 'Authentication failed.';
  } finally {
    $('auth-submit').disabled = false;
  }
}

async function enterApp(session) {
  if (!session?.user || session.user.is_anonymous) {
    showAuth('Please sign in with your email and password.');
    return;
  }
  $('auth-screen').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('account-email').textContent = session.user.email || 'Signed-in account';
  $('account-avatar').textContent = (session.user.email || 'A').charAt(0).toUpperCase();
  activeConversation = null;
  await loadConversations();
  await loadPersonality();
}

async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    toast(error.message);
    return;
  }
  activeConversation = null;
  conversations = [];
  $('messages').replaceChildren();
  showAuth('You have been signed out.');
}

async function api(path, options = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = { ...(options.headers || {}) };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...options, headers });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || 'Request failed.');
  return data;
}

function wireEvents() {
  $('auth-form').addEventListener('submit', submitAuth);
  $('auth-mode-toggle').addEventListener('click', toggleAuthMode);
  $('sign-out').addEventListener('click', signOut);

  $('new-chat').addEventListener('click', createConversation);
  $('chat-form').addEventListener('submit', sendMessage);
  $('message-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('chat-form').requestSubmit(); }
  });
  document.querySelectorAll('.nav-button').forEach(button => button.addEventListener('click', () => switchPanel(button.dataset.panel)));
  document.querySelectorAll('.suggestions button').forEach(button => button.addEventListener('click', () => { $('message-input').value = button.dataset.prompt; $('message-input').focus(); }));
  $('image-form').addEventListener('submit', generateImage);
  $('personality-form').addEventListener('submit', savePersonality);
  $('personality-form').elements.creativity.addEventListener('input', (event) => $('creativity-value').textContent = Number(event.target.value).toFixed(2));
  $('memory-form').addEventListener('submit', saveMemory);
  $('mobile-menu').addEventListener('click', () => document.querySelector('.sidebar').classList.toggle('open'));
}

async function loadConversations() {
  conversations = await api('/api/conversations');
  const list = $('conversation-list'); list.replaceChildren();
  conversations.forEach(conversation => {
    const button = document.createElement('button');
    button.className = `conversation-item ${activeConversation === conversation.id ? 'selected' : ''}`;
    button.textContent = conversation.title;
    button.addEventListener('click', () => openConversation(conversation.id));
    list.append(button);
  });
  if (!activeConversation && conversations.length) await openConversation(conversations[0].id);
}

async function createConversation() {
  try {
    const conversation = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'New conversation' }) });
    activeConversation = conversation.id;
    await loadConversations();
    $('messages').replaceChildren();
    $('messages').append(createWelcome());
    switchPanel('chat');
  } catch (error) { toast(error.message); }
}

function createWelcome() {
  const div = document.createElement('div'); div.className = 'welcome';
  div.innerHTML = '<div class="welcome-orb">A</div><p class="eyebrow">AETHER AI</p><h1>What would you like<br/>to explore today?</h1><p class="muted">Ask a question, work through an idea, or start something new.</p>';
  return div;
}

async function openConversation(id) {
  activeConversation = id;
  const messages = await api(`/api/conversations/${id}/messages`);
  $('messages').replaceChildren();
  if (!messages.length) $('messages').append(createWelcome());
  messages.forEach(renderMessage);
  $('messages').scrollTop = $('messages').scrollHeight;
  await loadConversationsListOnly();
  switchPanel('chat');
}

async function loadConversationsListOnly() {
  conversations = await api('/api/conversations');
  const list = $('conversation-list'); list.replaceChildren();
  conversations.forEach(conversation => {
    const button = document.createElement('button'); button.className = `conversation-item ${activeConversation === conversation.id ? 'selected' : ''}`;
    button.textContent = conversation.title; button.addEventListener('click', () => openConversation(conversation.id)); list.append(button);
  });
}

function renderMessage(message) {
  const row = document.createElement('article'); row.className = `message ${message.role}`;
  const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.textContent = message.role === 'assistant' ? 'A' : 'H';
  const body = document.createElement('div'); body.className = 'message-content';
  const label = document.createElement('div'); label.className = 'message-label'; label.textContent = message.role === 'assistant' ? 'AETHER' : 'YOU';
  const text = document.createElement('div'); text.textContent = message.content;
  body.append(label, text); row.append(avatar, body); $('messages').append(row);
}

async function sendMessage(event) {
  event.preventDefault(); const input = $('message-input'); const message = input.value.trim(); if (!message) return;
  try {
    if (!activeConversation) {
      const conversation = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: message.slice(0, 54) }) });
      activeConversation = conversation.id;
    }
    $('messages').querySelector('.welcome')?.remove();
    renderMessage({ role: 'user', content: message }); input.value = '';
    const pending = document.createElement('div'); pending.className = 'message assistant'; pending.id = 'pending'; pending.innerHTML = '<div class="message-avatar">A</div><div class="message-content"><div class="message-label">AETHER</div><div class="muted">Thinking…</div></div>';
    $('messages').append(pending); $('messages').scrollTop = $('messages').scrollHeight;
    const result = await api('/api/chat', { method: 'POST', body: JSON.stringify({ conversation_id: activeConversation, message }) });
    $('pending').remove(); renderMessage({ role: 'assistant', content: result.answer });
    await loadConversationsListOnly(); $('messages').scrollTop = $('messages').scrollHeight;
  } catch (error) { $('pending')?.remove(); toast(error.message); }
}

function switchPanel(name) {
  activePanel = name;
  ['chat', 'images', 'personality', 'memory'].forEach(panel => $(`${panel}-panel`).classList.toggle('hidden', panel !== name));
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.panel === name));
  $('panel-title').textContent = name === 'chat' ? 'Conversation' : name === 'images' ? 'Image Studio' : name === 'personality' ? 'Personality Studio' : 'Memory';
  if (name === 'memory') loadMemories();
  document.querySelector('.sidebar').classList.remove('open');
}

async function generateImage(event) {
  event.preventDefault();
  const prompt = $('image-prompt').value.trim();
  if (!prompt) return;
  const button = $('image-submit');
  button.disabled = true;
  button.textContent = 'Generating…';
  $('image-status').textContent = 'Creating your image. This may take a little while.';
  try {
    const result = await api('/api/images/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, size: $('image-size').value, quality: $('image-quality').value })
    });
    const gallery = $('image-results');
    gallery.replaceChildren();
    (result.images || []).forEach((imageData) => {
      const figure = document.createElement('figure');
      figure.className = 'generated-image';
      const image = document.createElement('img');
      image.src = imageData.data_url || imageData.url;
      image.alt = prompt;
      image.loading = 'lazy';
      const caption = document.createElement('figcaption');
      caption.textContent = prompt;
      figure.append(image, caption);
      gallery.append(figure);
    });
    $('image-status').textContent = 'Image generated.';
  } catch (error) {
    $('image-status').textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Generate image';
  }
}

async function loadPersonality() {
  try {
    const settings = await api('/api/personality'); const form = $('personality-form');
    Object.entries(settings).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; });
    $('creativity-value').textContent = Number(settings.creativity ?? .5).toFixed(2);
  } catch (error) { $('personality-status').textContent = error.message; }
}

async function savePersonality(event) {
  event.preventDefault(); const form = $('personality-form'); const values = Object.fromEntries(new FormData(form).entries());
  values.creativity = Number(values.creativity);
  try { await api('/api/personality', { method: 'PUT', body: JSON.stringify({ settings: values }) }); $('personality-status').textContent = 'Preferences saved.'; toast('Personality updated.'); }
  catch (error) { $('personality-status').textContent = error.message; }
}

async function loadMemories() {
  try {
    const memories = await api('/api/memories'); const list = $('memory-list'); list.replaceChildren();
    if (!memories.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No saved memories yet.'; list.append(empty); return; }
    memories.forEach(memory => {
      const item = document.createElement('article'); item.className = 'memory-item';
      const content = document.createElement('div'); const category = document.createElement('strong'); category.textContent = memory.category;
      const text = document.createElement('p'); text.textContent = memory.content; content.append(category, text);
      const remove = document.createElement('button'); remove.textContent = 'Delete'; remove.addEventListener('click', async () => { try { await api(`/api/memories/${memory.id}`, { method: 'DELETE' }); await loadMemories(); toast('Memory deleted.'); } catch (error) { toast(error.message); } });
      item.append(content, remove); list.append(item);
    });
  } catch (error) { toast(error.message); }
}

async function saveMemory(event) {
  event.preventDefault(); const form = event.currentTarget; const data = Object.fromEntries(new FormData(form).entries());
  try { await api('/api/memories', { method: 'POST', body: JSON.stringify({ category: data.category || 'general', content: data.content }) }); form.reset(); await loadMemories(); toast('Memory saved.'); }
  catch (error) { toast(error.message); }
}

let toastTimer;
function toast(message) { const node = $('toast'); node.textContent = message; node.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove('show'), 3000); }

init().catch(error => { showAuth(error.message); });
