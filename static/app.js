import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.95.0';

const $ = (id) => document.getElementById(id);
let supabase;
let activeConversation = null;
let activePanel = 'chat';
let activeWorkspace = 'assistant';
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

  $('new-chat').addEventListener('click', () => { activeWorkspace = 'assistant'; createConversation(); });
  $('new-rp').addEventListener('click', () => { activeWorkspace = 'roleplay'; createConversation(); });
  $('rp-chat-form').addEventListener('submit', sendMessage);
  $('rp-message-input').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('rp-chat-form').requestSubmit(); }
  });
  $('clear-rp-messages').addEventListener('click', clearCurrentMessages);
  $('rp-personality-form').addEventListener('submit', saveRoleplayPersonality);
  $('rp-personality-form').elements.creativity.addEventListener('input', e => $('rp-creativity-value').textContent = Number(e.target.value).toFixed(2));
  $('rp-memory-form').addEventListener('submit', saveRoleplayMemory);
  $('chat-form').addEventListener('submit', sendMessage);
  $('message-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('chat-form').requestSubmit(); }
  });
  document.querySelectorAll('.nav-button').forEach(button => button.addEventListener('click', () => {
    const panel = button.dataset.panel;
    if (panel === 'chat' || panel === 'roleplay') {
      activeWorkspace = panel === 'roleplay' ? 'roleplay' : 'assistant';
      activeConversation = null;
      loadConversations().catch(error => toast(error.message));
    }
    switchPanel(panel);
  }));
  document.querySelectorAll('.suggestions button').forEach(button => button.addEventListener('click', () => { $('message-input').value = button.dataset.prompt; $('message-input').focus(); }));
  $('image-form').addEventListener('submit', generateImage);
  $('personality-form').addEventListener('submit', savePersonality);
  $('personality-form').elements.creativity.addEventListener('input', (event) => $('creativity-value').textContent = Number(event.target.value).toFixed(2));
  $('memory-form').addEventListener('submit', saveMemory);
  $('mobile-menu').addEventListener('click', () => document.querySelector('.sidebar').classList.toggle('open'));
}

async function loadConversations() {
  conversations = await api(`/api/conversations?workspace=${activeWorkspace}`);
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
    const conversation = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: 'New conversation', workspace: activeWorkspace }) });
    activeConversation = conversation.id;
    await loadConversations();
    const target = activeWorkspace === 'roleplay' ? $('rp-messages') : $('messages');
    target.replaceChildren();
    target.append(createWelcome());
    switchPanel(activeWorkspace === 'roleplay' ? 'roleplay' : 'chat');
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
  const target = activeWorkspace === 'roleplay' ? $('rp-messages') : $('messages');
  target.replaceChildren();
  if (!messages.length) target.append(createWelcome());
  messages.forEach(renderMessage);
  target.scrollTop = target.scrollHeight;
  await loadConversationsListOnly();
  switchPanel(activeWorkspace === 'roleplay' ? 'roleplay' : 'chat');
}

async function loadConversationsListOnly() {
  conversations = await api(`/api/conversations?workspace=${activeWorkspace}`);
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
  body.append(label, text);
  if (message.id) { const remove = document.createElement('button'); remove.className = 'delete-message'; remove.type = 'button'; remove.textContent = 'Delete'; remove.addEventListener('click', async () => { if (!confirm('Delete this message?')) return; try { await api(`/api/messages/${message.id}`, { method: 'DELETE' }); row.remove(); } catch (error) { toast(error.message); } }); body.append(remove); }
  row.append(avatar, body); (activeWorkspace === 'roleplay' ? $('rp-messages') : $('messages')).append(row);
}

async function sendMessage(event) {
  event.preventDefault(); const input = activeWorkspace === 'roleplay' ? $('rp-message-input') : $('message-input'); const message = input.value.trim(); if (!message) return;
  try {
    if (!activeConversation) {
      const conversation = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: message.slice(0, 54) }) });
      activeConversation = conversation.id;
    }
    const target = activeWorkspace === 'roleplay' ? $('rp-messages') : $('messages');
    target.querySelector('.welcome')?.remove();
    renderMessage({ role: 'user', content: message }); input.value = '';
    const pending = document.createElement('div'); pending.className = 'message assistant'; pending.id = 'pending'; pending.innerHTML = '<div class="message-avatar">A</div><div class="message-content"><div class="message-label">AETHER</div><div class="muted">Thinking…</div></div>';
    target.append(pending); target.scrollTop = target.scrollHeight;
    const result = await api('/api/chat', { method: 'POST', body: JSON.stringify({ conversation_id: activeConversation, message }) });
    $('pending').remove();
    const latestMessages = await api(`/api/conversations/${activeConversation}/messages`);
    target.replaceChildren();
    latestMessages.forEach(renderMessage);
    await loadConversationsListOnly(); target.scrollTop = target.scrollHeight;
  } catch (error) { $('pending')?.remove(); toast(error.message); }
}

function switchPanel(name) {
  activePanel = name;
  ['chat', 'roleplay', 'images', 'personality', 'roleplay-personality', 'memory', 'roleplay-memory'].forEach(panel => $(`${panel}-panel`).classList.toggle('hidden', panel !== name));
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('active', button.dataset.panel === name));
  $('panel-title').textContent = ({chat:'Conversation',roleplay:'Creative RP',images:'Image Studio',personality:'Personality Studio','roleplay-personality':'RP Personality',memory:'Memory','roleplay-memory':'RP Memory'})[name] || 'AETHER';
  if (name === 'roleplay-personality') loadRoleplayPersonality();
  if (name === 'roleplay-memory') loadRoleplayMemories();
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

async function clearCurrentMessages() {
  if (!activeConversation || activeWorkspace !== 'roleplay' || !confirm('Clear all messages in this RP conversation? Saved RP memories and personality will remain.')) return;
  try { await api(`/api/conversations/${activeConversation}/messages`, { method: 'DELETE' }); $('rp-messages').replaceChildren(createWelcome()); }
  catch (error) { toast(error.message); }
}

async function loadRoleplayPersonality() {
  try { const settings = await api('/api/roleplay/personality'); const form = $('rp-personality-form'); Object.entries(settings).forEach(([key,value]) => { if(form.elements[key]) form.elements[key].value=value; }); $('rp-creativity-value').textContent = Number(settings.creativity ?? .8).toFixed(2); }
  catch(error) { $('rp-personality-status').textContent = error.message; }
}
async function saveRoleplayPersonality(event) {
  event.preventDefault(); const values = Object.fromEntries(new FormData($('rp-personality-form')).entries()); values.creativity = Number(values.creativity);
  try { await api('/api/roleplay/personality',{method:'PUT',body:JSON.stringify({settings:values})}); $('rp-personality-status').textContent='RP preferences saved.'; }
  catch(error) { $('rp-personality-status').textContent=error.message; }
}
async function loadRoleplayMemories() {
  try { const memories=await api('/api/roleplay/memories'); const list=$('rp-memory-list'); list.replaceChildren(); if(!memories.length){const p=document.createElement('p');p.className='muted';p.textContent='No RP memories saved yet.';list.append(p);return;} memories.forEach(memory=>{const item=document.createElement('article');item.className='memory-item';const content=document.createElement('div');const category=document.createElement('strong');category.textContent=memory.category;const p=document.createElement('p');p.textContent=memory.content;content.append(category,p);const del=document.createElement('button');del.textContent='Delete';del.addEventListener('click',async()=>{try{await api(`/api/roleplay/memories/${memory.id}`,{method:'DELETE'});await loadRoleplayMemories();}catch(error){toast(error.message);}});item.append(content,del);list.append(item);}); }
  catch(error){toast(error.message);}
}
async function saveRoleplayMemory(event) {
  event.preventDefault();const form=$('rp-memory-form');const data=Object.fromEntries(new FormData(form).entries());
  try{await api('/api/roleplay/memories',{method:'POST',body:JSON.stringify({category:data.category||'general',content:data.content})});form.reset();await loadRoleplayMemories();toast('RP memory saved.');}catch(error){toast(error.message);}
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
