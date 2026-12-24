(() => {
  const $ = id => document.getElementById(id);
  const redirectUri = 'http://localhost:8765/';
  const commandKeys = new Set(['w', 'a', 's', 'd', 'r']);
  let clientId = '';
  let accessToken = '';
  let refreshToken = '';
  let broadcasterId = '';
  let socket = null;
  let manuallyDisconnected = false;
  let reconnectTimer = null;
  let reconnectDelay = 1000;
  let refreshTimer = null;
  let refreshInFlight = null;
  const sockets = new Set();
  const seenMessages = new Set();
  const lastInputByChatter = new Map();

  function base64url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function makeChallenge(verifier) {
    const bytes = new TextEncoder().encode(verifier);
    return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  }

  function tokenHeaders() {
    return { Authorization: `Bearer ${accessToken}`, 'Client-Id': clientId };
  }

  async function exchangeToken(form) {
    const response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...form })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || `Twitch token request failed (${response.status})`);
    accessToken = result.access_token;
    refreshToken = result.refresh_token || refreshToken;
    scheduleRefresh(result.expires_in || 14400);
    if ($('rememberTwitch').checked && refreshToken) localStorage.setItem('evertwitch_refresh_token', refreshToken);
    else localStorage.removeItem('evertwitch_refresh_token');
    return result;
  }

  function scheduleRefresh(expiresIn) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      if (!refreshToken) {
        stopSocket();
        window.EverTwitch.setChatState('Twitch authorization expired. Reconnect to resume chat input.', true);
        return;
      }
      try {
        await refreshAccessToken();
        window.EverTwitch.setChatState('Twitch authorization renewed; chat input is active.');
      } catch (error) {
        stopSocket();
        window.EverTwitch.setChatState(`Twitch token renewal failed: ${error.message}`, true);
      }
    }, Math.max(30_000, (expiresIn - 300) * 1000));
  }

  async function refreshAccessToken() {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = exchangeToken({ grant_type: 'refresh_token', refresh_token: refreshToken })
      .finally(() => { refreshInFlight = null; });
    return refreshInFlight;
  }

  async function apiFetch(url, options = {}, retry = true) {
    const response = await fetch(url, { ...options, headers: { ...tokenHeaders(), ...(options.headers || {}) } });
    if (response.status === 401 && retry && refreshToken) {
      await refreshAccessToken();
      return apiFetch(url, options, false);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Twitch API request failed (${response.status})`);
    }
    return response.json();
  }

  async function connectChat() {
    const users = await apiFetch('https://api.twitch.tv/helix/users');
    if (!users.data || !users.data.length) throw new Error('Twitch did not return the authorized account.');
    const broadcaster = users.data[0];
    broadcasterId = broadcaster.id;
    $('clientId').dataset.channel = broadcaster.display_name;
    window.EverTwitch.setChatState(`Connecting to ${broadcaster.display_name} chat…`);
    manuallyDisconnected = false;
    connectEventSub('wss://eventsub.wss.twitch.tv/ws', false);
  }

  async function subscribeToChat(sessionId) {
    await apiFetch('https://api.twitch.tv/helix/eventsub/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'channel.chat.message',
        version: '1',
        condition: { broadcaster_user_id: broadcasterId, user_id: broadcasterId },
        transport: { method: 'websocket', session_id: sessionId }
      })
    });
    window.EverTwitch.setChatState(`Connected to ${$('clientId').dataset.channel || 'Twitch'} chat. Type w, a, s, d or r as a one-character message.`);
  }

  function connectEventSub(url, transferred) {
    clearTimeout(reconnectTimer);
    const previous = socket;
    const current = new WebSocket(url);
    socket = current;
    sockets.add(current);
    current.onopen = () => {
      reconnectDelay = 1000;
    };
    current.onmessage = async message => {
      let data;
      try { data = JSON.parse(message.data); } catch (_) { return; }
      const kind = data.metadata && data.metadata.message_type;
      if (kind === 'session_welcome') {
        if (transferred) {
          if (previous && previous !== current) previous.close();
          window.EverTwitch.setChatState('Twitch chat reconnected.');
          return;
        }
        try { await subscribeToChat(data.payload.session.id); }
        catch (error) { window.EverTwitch.setChatState(`Chat subscription failed: ${error.message}`, true); }
      } else if (kind === 'session_reconnect') {
        connectEventSub(data.payload.session.reconnect_url, true);
      } else if (kind === 'notification' && data.metadata.subscription_type === 'channel.chat.message') {
        acceptChatMessage(data.payload.event);
      } else if (kind === 'revocation') {
        window.EverTwitch.setChatState('Twitch revoked the chat subscription. Reconnect to resume.', true);
      }
    };
    current.onerror = () => window.EverTwitch.setChatState('Twitch chat connection error.', true);
    current.onclose = () => {
      sockets.delete(current);
      if (socket !== current || manuallyDisconnected || !accessToken) return;
      window.EverTwitch.setChatState('Twitch chat connection lost; reconnecting…', true);
      reconnectTimer = setTimeout(() => connectEventSub('wss://eventsub.wss.twitch.tv/ws', false), reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
    };
  }

  function acceptChatMessage(event) {
    if (!event || event.message_type !== 'text' || !event.message) return;
    const id = event.message_id;
    if (!id || seenMessages.has(id)) return;
    seenMessages.add(id);
    if (seenMessages.size > 2000) seenMessages.delete(seenMessages.values().next().value);
    const text = event.message.text.trim().toLowerCase();
    if (text.length !== 1 || !commandKeys.has(text)) return;
    const chatter = event.chatter_user_login || event.chatter_user_name || 'viewer';
    const chatterId = event.chatter_user_id || chatter;
    const now = Date.now();
    const previous = lastInputByChatter.get(chatterId) || 0;
    if (now - previous < 750) return;
    if (!window.EverTwitch.queueChatCommand(text, chatter)) return;
    lastInputByChatter.set(chatterId, now);
    if (lastInputByChatter.size > 5000) {
      for (const [userId, timestamp] of lastInputByChatter) {
        if (now - timestamp > 15 * 60_000) lastInputByChatter.delete(userId);
      }
      while (lastInputByChatter.size > 6000) lastInputByChatter.delete(lastInputByChatter.keys().next().value);
    }
  }

  function stopSocket() {
    manuallyDisconnected = true;
    clearTimeout(reconnectTimer);
    clearTimeout(refreshTimer);
    for (const activeSocket of sockets) activeSocket.close();
    sockets.clear();
    socket = null;
    accessToken = '';
    broadcasterId = '';
    $('disconnectTwitch').disabled = true;
    $('connectTwitch').disabled = false;
  }

  async function startOAuth() {
    clientId = $('clientId').value.trim();
    if (!clientId) throw new Error('Enter your Twitch app Client ID first.');
    localStorage.setItem('evertwitch_client_id', clientId);
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const state = base64url(crypto.getRandomValues(new Uint8Array(18)));
    sessionStorage.setItem('evertwitch_oauth_verifier', verifier);
    sessionStorage.setItem('evertwitch_oauth_state', state);
    sessionStorage.setItem('evertwitch_oauth_client_id', clientId);
    sessionStorage.setItem('evertwitch_remember', String($('rememberTwitch').checked));
    const url = new URL('https://id.twitch.tv/oauth2/authorize');
    url.search = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirectUri,
      scope: 'user:read:chat', state, code_challenge: await makeChallenge(verifier),
      code_challenge_method: 'S256'
    });
    location.assign(url);
  }

  async function finishOAuthRedirect() {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (!code) {
      if (params.has('error')) {
        const reason = params.get('error_description') || params.get('error');
        history.replaceState(null, '', location.pathname);
        throw new Error(`Twitch authorization was not completed: ${reason}`);
      }
      return false;
    }
    const expectedState = sessionStorage.getItem('evertwitch_oauth_state');
    const receivedState = params.get('state');
    const verifier = sessionStorage.getItem('evertwitch_oauth_verifier');
    clientId = sessionStorage.getItem('evertwitch_oauth_client_id') || '';
    $('clientId').value = clientId;
    $('rememberTwitch').checked = sessionStorage.getItem('evertwitch_remember') === 'true';
    history.replaceState(null, '', location.pathname);
    if (!expectedState || receivedState !== expectedState || !verifier || !clientId) {
      throw new Error('Twitch sign-in state did not match. Please connect again.');
    }
    sessionStorage.removeItem('evertwitch_oauth_state');
    sessionStorage.removeItem('evertwitch_oauth_verifier');
    sessionStorage.removeItem('evertwitch_oauth_client_id');
    sessionStorage.removeItem('evertwitch_remember');
    const result = await exchangeToken({
      grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier
    });
    if (!$('rememberTwitch').checked) localStorage.removeItem('evertwitch_refresh_token');
    $('disconnectTwitch').disabled = false;
    $('connectTwitch').disabled = true;
    await connectChat();
    return Boolean(result.access_token);
  }

  async function restoreRememberedConnection() {
    clientId = localStorage.getItem('evertwitch_client_id') || '';
    refreshToken = localStorage.getItem('evertwitch_refresh_token') || '';
    $('clientId').value = clientId;
    if (!clientId || !refreshToken) return;
    $('rememberTwitch').checked = true;
    $('connectTwitch').disabled = true;
    window.EverTwitch.setChatState('Restoring the saved Twitch connection…');
    try {
      await refreshAccessToken();
      $('disconnectTwitch').disabled = false;
      await connectChat();
    } catch (error) {
      stopSocket();
      window.EverTwitch.setChatState(`Saved Twitch connection expired: ${error.message}`, true);
    }
  }

  $('connectTwitch').addEventListener('click', async () => {
    $('connectTwitch').disabled = true;
    try { await startOAuth(); }
    catch (error) {
      $('connectTwitch').disabled = false;
      window.EverTwitch.setChatState(error.message, true);
    }
  });
  $('disconnectTwitch').addEventListener('click', () => {
    stopSocket();
    refreshToken = '';
    localStorage.removeItem('evertwitch_refresh_token');
    $('rememberTwitch').checked = false;
    window.EverTwitch.setChatState('Disconnected.');
  });

  (async () => {
    try {
      if (await finishOAuthRedirect()) return;
      await restoreRememberedConnection();
    } catch (error) {
      $('connectTwitch').disabled = false;
      window.EverTwitch.setChatState(error.message, true);
    }
  })();
})();
