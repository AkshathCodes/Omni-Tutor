'use strict';
const $ = id => document.getElementById(id);
const bridge = window.tutor;
const isNotch = location.hash === '#notch';
document.documentElement.dataset.window = isNotch ? 'notch' : 'workspace';
$('notch').hidden = !isNotch;
const systemTheme = matchMedia('(prefers-color-scheme: light)');
const welcome = $('transcript').firstElementChild;
const statusNames = {
  ready: 'Ready', listening: 'Listening', transcribing: 'Transcribing',
  capturing: 'Capturing', thinking: 'Thinking', responding: 'Responding', speaking: 'Speaking',
  waiting: 'Waiting for you',
};
let state;
let sender;
let activePage = isNotch ? 'overview' : 'tutor';
let overviewKey;
let activeText;
let renderedTurns;
let selectedImage;
let loadedImage;
let modelCache = [];
let audio;
let spokenPending;

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}
function showPage(page) {
  activePage = page;
  for (const button of document.querySelectorAll('[data-page]')) {
    const current = button.dataset.page === page;
    button.classList.toggle('active', current);
    if (current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    $(button.dataset.page + '-page').hidden = !current;
  }
  if (page === 'settings') void refreshModels();
  if (page === 'sessions' && state) renderSessions();
  if (page === 'overview' && state) renderOverview();
}
function showOptions(id, open) {
  if (id === 'capture-options' || open) {
    $('capture-options').hidden = id !== 'capture-options' || !open;
    $('screen-button').setAttribute('aria-expanded', String(!$('capture-options').hidden));
  }
}
function renderTheme() {
  if (!state) return;
  const chosen = state.settings.theme;
  document.documentElement.dataset.theme = chosen === 'system' ? (systemTheme.matches ? 'light' : 'dark') : chosen;
  document.documentElement.dataset.reducedMotion = String(state.settings.reducedMotion);
}
function turn(role, content) {
  const article = document.createElement('article');
  article.className = 'turn';
  article.dataset.role = role;
  const label = document.createElement('strong');
  label.textContent = role === 'user' ? 'You' : 'Tutor';
  const paragraph = document.createElement('p');
  paragraph.textContent = content;
  article.append(label, paragraph);
  return article;
}
function scrollConversation() {
  const region = $('transcript');
  region.scrollTop = region.scrollHeight;
}
function setOptions(element, values, selected) {
  const previous = selected ?? element.value;
  const signature = JSON.stringify(values);
  if (element.dataset.options !== signature) {
    element.replaceChildren(...values.map(item => new Option(item.label, item.value)));
    element.dataset.options = signature;
  }
  if (values.some(item => item.value === previous)) element.value = previous;
}
function modelOptions() {
  if (!state) return;
  const selected = state.settings.model;
  const items = [...new Set([selected, ...modelCache])].filter(Boolean);
  setOptions($('model'), items.map(model => ({ label: model, value: model })), selected);
}
async function refreshModels() {
  text($('model-status'), 'Checking local Ollama…');
  modelCache = await bridge.models().catch(() => []);
  modelOptions();
  text($('model-status'), modelCache.length ? modelCache.length + ' installed models' :
    'No local models found. Check that Ollama is running.');
}
function renderSessions() {
  text($('history-status'), state.settings.remember ? 'History is saved on this computer.' :
    'History is available for this run. Saving is off.');
  const items = [];
  const first = state.messages[0];
  if (first) items.push({ id: state.currentId, title: first.content.slice(0, 90), current: true });
  items.push(...state.recent);
  $('session-list').replaceChildren(...items.map(session => {
    const row = document.createElement('div');
    row.className = 'row';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'session-label';
    open.textContent = session.title;
    open.disabled = !!session.current;
    if (!session.current) open.addEventListener('click', async () => {
      await bridge.session('open', session.id);
      showPage('tutor');
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'quiet';
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', 'Delete ' + session.title);
    remove.addEventListener('click', () => invoke(bridge.session('delete', session.id)));
    row.append(open, remove);
    return row;
  }));
}
function renderOverview() {
  const first = state.messages.find(message => message.role === 'user');
  const busy = state.status !== 'ready';
  const now = new Date();
  text($('greeting'), now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening');
  text($('today'), now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }));
  text($('notch-summary'), first ? first.content.slice(0, 88) :
    'Ask about a diagram, an equation, or a line of code.');
  $('notch-start').firstChild.textContent = first ? 'Resume tutoring ' : 'Ask the tutor ';
  text($('notch-context'), state.capture?.attached ? state.capture.name : 'No screenshot attached');
  text($('notch-history'), state.settings.remember ? 'Saved on this computer' : 'This run only');
  const items = state.recent.slice(0, 3);
  const key = JSON.stringify([items, busy]);
  if (key === overviewKey) return;
  overviewKey = key;
  const list = $('notch-recents');
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.textContent = 'Earlier sessions appear here after you start a new one.';
    list.append(empty);
  }
  for (const session of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = busy;
    button.className = 'notch-session';
    button.textContent = session.title;
    button.addEventListener('click', async () => {
      await bridge.session('open', session.id);
      showPage('tutor');
    });
    list.append(button);
  }
}

function apply(next) {
  const previous = state;
  state = next;
  if (next.client !== undefined) sender = next.client;
  renderTheme();
  const { settings, status, error, draft, capture, mark, microphone } = next;
  document.documentElement.dataset.capture = String(!!capture);
  if (isNotch) {
    document.documentElement.dataset.notch = next.notchOpen ? 'open' : 'closed';
    document.documentElement.dataset.companion = String(!!next.notchCompanion);
    $('notch-toggle').setAttribute('aria-expanded', String(!!next.notchOpen));
    $('notch-toggle').setAttribute('aria-label', next.notchOpen ? 'Collapse Omni Tutor' : 'Open Omni Tutor companion');
    $('notch-toggle').disabled = !!next.panelOpening;
    if (next.notchOpen && (!previous?.notchOpen || previous.notchCompanion !== next.notchCompanion)) {
      showPage(next.notchCompanion ? 'tutor' : 'overview');
      if (next.hotkeyOwner === undefined) $(next.notchCompanion ? 'question' : 'notch-start').focus();
    }
  }
  const hotkey = sender !== undefined && next.hotkeyOwner === sender;
  if (hotkey && previous?.hotkeyOwner !== sender) showPage('tutor');
  const cloud = settings.route === 'frontier';
  const demo = !cloud && settings.provider === 'demo';
  const providerName = cloud ? 'Frontier · ChatGPT' : demo ? 'Local · Offline demo' : 'Local · Ollama';
  const account = next.chatgpt ?? { status: 'disconnected' };
  const connected = account.status === 'connected';
  const connecting = account.status === 'connecting';
  text($('account-state'), connecting ? 'Waiting for browser sign-in' :
    connected ? 'Account connected' +
      (account.sharing ? ' · Plan usage enabled' : ' · Plan usage off') :
      account.status === 'reauth_required' ? 'Sign-in required again' : 'Disconnected');
  $('connect-chatgpt').hidden = connecting || (connected && account.sharing);
  $('cancel-chatgpt').hidden = !connecting;
  $('disconnect-chatgpt').hidden = !connected && account.status !== 'reauth_required';
  $('usage-chatgpt').hidden = !connected;
  $('refresh-chatgpt').disabled = !connected || !account.sharing;
  const catalog = next.chatgptModels ?? [];
  setOptions($('chatgptModel'), [{label: 'Choose a model', value: ''},
    ...catalog.map(model => ({label: model.displayName, value: model.slug}))], settings.chatgptModel ?? '');
  $('chatgptModel').disabled = !catalog.length;
  $('cloudConsent').disabled = !settings.cloudConsent && (!connected || !account.sharing || !catalog.length);
  text($('notch-reason-detail'), !connected ? 'Connect your ChatGPT plan' :
    !account.sharing || !settings.cloudConsent ? 'Set up your reasoning model' : 'Use your ChatGPT subscription');
  $('send').firstChild.textContent = 'Ask ';
  const turnActive = ['thinking', 'responding', 'speaking', 'waiting'].includes(status);
  const recording = microphone !== null && microphone === sender;
  const busy = status !== 'ready';
  const set = (id, property, value) => { if ($(id)[property] !== value) $(id)[property] = value; };
  if (audio?.granted && microphone !== sender && !audio.processing) cancelMic();
  if (hotkey && next.hotkeyHeld && recording && !audio) void startMic(true);
  if (audio?.hotkey && !next.hotkeyHeld && !audio.released) {
    audio.released = true;
    if (audio.recorder?.state === 'recording') audio.recorder.stop();
    else if (audio.streaming) stopStreaming(audio);
    else if (!audio.recorder) cancelMic();
  }
  text($('provider-indicator'), providerName);
  text($('notch-provider'), providerName);
  text($('turn-label'), demo ? 'Offline demo' : cloud ? (settings.chatgptModel || 'ChatGPT plan') : settings.model);
  for (const button of document.querySelectorAll('[data-route]')) {
    button.setAttribute('aria-pressed', String(button.dataset.route === settings.route));
    button.disabled = busy;
  }
  $('status').dataset.state = status;
  text($('status-text'), next.study ? 'Step ' + next.study.current :
    statusNames[status] ?? 'Ready');
  text($('error'), error);
  $('error').hidden = !error;
  $('stop').hidden = !turnActive && status !== 'transcribing' && !(hotkey && busy);
  $('next-study').hidden = !next.study?.waiting || next.study.owner !== sender;
  $('send').hidden = !!next.study;
  $('send').disabled = busy || (!!capture?.attached && loadedImage !== capture.id);
  $('new-session').disabled = busy;
  $('notch-new-session').disabled = busy;
  $('screen-button').disabled = busy;
  $('record').disabled = busy && !recording;
  $('record').setAttribute('aria-pressed', String(recording));
  text($('record-label'), recording ? (hotkey ? 'Release shortcut' : 'End recording') : 'Mic');
  $('wave').hidden = !recording;
  $('capture-window').disabled = busy || !next.hasTarget;
  $('capture-window').title = next.hasTarget ? '' : 'Invoke the companion while the study window is active.';
  $('capture-display').disabled = busy || !next.displays.length;
  setOptions($('display-select'), next.displays.map(d => ({ value: String(d.id), label: d.label })));
  for (const id of ['provider', 'route', 'theme']) set(id, 'value', settings[id]);
  for (const id of ['speak', 'remember', 'reducedMotion', 'cloudConsent', 'backgroundConsent']) set(id, 'checked', settings[id]);
  text($('settings-hotkey'), next.shortcutAvailable ? 'Hold Ctrl + Left Alt' : 'Shortcut unavailable');
  text($('voice-engine'), next.voiceEngine);
  modelOptions();

  const transcriptKey = JSON.stringify(next.messages);
  if (transcriptKey !== renderedTurns || (!turnActive && activeText)) {
    const elements = next.messages.map(message => turn(message.role, message.content));
    $('transcript').replaceChildren(...(elements.length ? elements : [welcome]));
    renderedTurns = transcriptKey;
    activeText = null;
    scrollConversation();
  }
  if (draft) activeParagraph().textContent = draft;

  const captureId = capture?.id;
  if (selectedImage !== captureId) {
    selectedImage = captureId;
    loadedImage = undefined;
    $('capture-preview').removeAttribute('src');
    if (captureId) void invoke(bridge.preview(captureId).then(image => {
      if (image && selectedImage === captureId) $('capture-preview').src = image;
    }));
  }
  $('diagram').hidden = !!capture;
  $('capture-preview').hidden = !capture;
  $('clear-capture').hidden = !capture;
  $('shared-context').hidden = !capture;
  const surfaceKind = capture?.kind === 'display' ? 'Display' : 'Study window';
  const placement = capture?.hasDesktopBounds ? '' : ' · Preview only';
  text($('shared-name'), capture?.name ?? '');
  text($('shared-detail'), capture ? surfaceKind + (capture.attached
    ? (cloud ? ' · Attached for Frontier' : ' · Attached locally') : ' · Used in last turn') + placement : '');
  if (capture) $('artboard').style.setProperty('--capture-ratio', String(capture.size.width / capture.size.height));
  text($('material-title'), capture ? 'Screenshot preview' : 'Force components');
  text($('material-type'), capture ? (capture.hasDesktopBounds ? surfaceKind : 'Preview only') : 'Sample lesson');
  text($('material-detail'), capture ? capture.name : 'Mechanics · Vectors');
  const visibleMark = mark && mark.frameId === (captureId || 'demo-vector') ? mark : null;
  $('preview-mark').hidden = !visibleMark;
  $('desktop-mark').hidden = !capture?.hasDesktopBounds || !visibleMark;
  $('desktop-mark').disabled = busy;
  if (visibleMark) {
    const indicator = $('preview-mark');
    indicator.className = visibleMark.type;
    indicator.style.left = visibleMark.x * 100 + '%';
    indicator.style.top = visibleMark.y * 100 + '%';
    indicator.style.width = visibleMark.width * 100 + '%';
    indicator.style.height = visibleMark.height * 100 + '%';
    text($('preview-label'), visibleMark.label);
    $('preview-label').hidden = !visibleMark.label;
  }
  if (activePage === 'sessions') renderSessions();
  if (activePage === 'overview') renderOverview();
  maybeSubmitSpokenQuestion();
}
function activeParagraph() {
  if (!activeText) {
    const item = turn('assistant', '');
    activeText = item.querySelector('p');
    $('transcript').append(item);
  }
  return activeText;
}
function invoke(promise) {
  return promise.catch(() => {
    text($('error'), 'The desktop companion could not complete that action.');
    $('error').hidden = false;
  });
}
async function submitQuestion(question) {
  const previous = $('question').value;
  $('question').value = '';
  $('send').disabled = true;
  showOptions('capture-options', false);
  const accepted = await invoke(bridge.ask(question));
  if (accepted === false && !$('question').value) $('question').value = previous || question;
  $('send').disabled = state.status !== 'ready';
}

function ask(question) {
  if (!question.trim() || !state || state.status !== 'ready') return;
  if (state.capture?.attached && loadedImage !== state.capture.id) return;
  void submitQuestion(question);
}
function maybeSubmitSpokenQuestion() {
  if (!spokenPending || audio || state?.status !== 'ready') return;
  const question = spokenPending;
  spokenPending = undefined;
  if (state.hotkeyOwner === sender && state.capture?.attached) void submitQuestion(question);
}
$('compose').addEventListener('submit', event => {
  event.preventDefault();
  ask($('question').value);
});
$('capture-preview').addEventListener('load', () => {
  loadedImage = selectedImage;
  if (state?.status === 'ready') $('send').disabled = false;
  maybeSubmitSpokenQuestion();
});
$('question').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!$('send').disabled) $('compose').requestSubmit();
  }
});
for (const example of document.querySelectorAll('[data-question]')) {
  example.addEventListener('click', () => ask(example.dataset.question));
}
for (const button of document.querySelectorAll('[data-page]')) {
  button.addEventListener('click', () => showPage(button.dataset.page));
}
$('screen-button').addEventListener('click', () => showOptions('capture-options', $('capture-options').hidden));
for (const button of document.querySelectorAll('[data-route]')) {
  button.addEventListener('click', () => invoke(bridge.settings({ route: button.dataset.route })));
}
$('capture-window').addEventListener('click', () => {
  showOptions('capture-options', false);
  invoke(bridge.capture({ kind: 'window' }));
});
$('capture-display').addEventListener('click', () => {
  showOptions('capture-options', false);
  invoke(bridge.capture({ kind: 'display', displayId: Number($('display-select').value) }));
});
$('desktop-mark').addEventListener('click', () => invoke(bridge.desktopMark()));
$('clear-capture').addEventListener('click', () => invoke(bridge.clear()));
$('float-clear').addEventListener('click', () => invoke(bridge.clear()));
for (const button of document.querySelectorAll('[data-new-session]')) button.addEventListener('click', async () => {
  await bridge.session('new');
  showPage('tutor');
  $('question').focus();
});
$('delete-all').addEventListener('click', () => {
  if (confirm('Delete all local conversation history?')) invoke(bridge.session('deleteAll'));
});
$('source-toggle').addEventListener('click', () => showPage('settings'));
$('refresh-models').addEventListener('click', () => void refreshModels());
for (const [id, action] of Object.entries({
  'connect-chatgpt': 'connect', 'cancel-chatgpt': 'cancel', 'disconnect-chatgpt': 'disconnect',
  'usage-chatgpt': 'usage', 'refresh-chatgpt': 'models',
})) {
  $(id).addEventListener('click', async () => {
    const feedback = $('account-feedback');
    $(id).disabled = true;
    const result = await bridge.account(action).catch(() => 'The ChatGPT connection could not be updated.');
    text(feedback, result);
    feedback.hidden = !result;
    $(id).disabled = id === 'refresh-chatgpt' && !state.chatgpt?.sharing;
  });
}
$('open-float').addEventListener('click', () => invoke(bridge.window('float')));
$('expand').addEventListener('click', () => invoke(bridge.window('open')));
$('notch-toggle').addEventListener('click', () => invoke(bridge.window('float')));
$('companion-dashboard').addEventListener('click', () => invoke(bridge.window('dashboard')));
$('notch-start').addEventListener('click', () => {
  showPage('tutor');
  $('question').focus();
});
$('notch-screen').addEventListener('click', () => {
  showPage('tutor');
  showOptions('capture-options', true);
  $('capture-window').focus();
});
$('notch-reason').addEventListener('click', async () => {
  if (state.chatgpt?.status !== 'connected' || !state.chatgpt.sharing ||
      !state.settings.cloudConsent || !state.chatgptModels?.length) {
    showPage('settings');
    $(state.chatgpt?.sharing ? (state.chatgptModels?.length ? 'cloudConsent' : 'refresh-chatgpt') : 'connect-chatgpt').focus();
    return;
  }
  await invoke(bridge.settings({ route: 'frontier' }));
  showPage('tutor');
  $('question').focus();
});
$('stop').addEventListener('click', () => { cancelMic(); invoke(bridge.stop()); });
$('next-study').addEventListener('click', () => invoke(bridge.nextStudy()));
for (const id of ['provider', 'route', 'theme', 'model', 'speak', 'remember', 'reducedMotion', 'cloudConsent', 'chatgptModel', 'backgroundConsent']) {
  $(id).addEventListener('change', event => {
    const element = event.target;
    invoke(bridge.settings({ [id]: element.type === 'checkbox' ? element.checked : element.value }));
  });
}

function release(recording) {
  clearTimeout(recording.timer);
  cancelAnimationFrame(recording.animation);
  recording.stream?.getTracks().forEach(track => track.stop());
  recording.processor?.disconnect();
  recording.source?.disconnect();
  void recording.context?.close().catch(() => {});
}
function stopStreaming(recording) {
  if (recording.stopped) return;
  recording.stopped = true;
  recording.processor?.disconnect();
  void stopped(recording);
}
function cancelMic() {
  const recording = audio;
  if (!recording) return;
  audio = null;
  recording.cancelled = true;
  if (recording.recorder?.state === 'recording') recording.recorder.stop();
  release(recording);
  invoke(bridge.microphone(false));
}
async function stopped(recording) {
  release(recording);
  if (audio !== recording || recording.cancelled) return;
  recording.processing = true;
  try {
    let pcm;
    if (recording.streaming) {
      pcm = new Int16Array(recording.pcmLength);
      let offset = 0;
      for (const chunk of recording.pcmChunks) { pcm.set(chunk, offset); offset += chunk.length; }
    } else {
      const blob = new Blob(recording.chunks, { type: recording.recorder.mimeType });
      const decoder = new AudioContext();
      let decoded;
      try { decoded = await decoder.decodeAudioData(await blob.arrayBuffer()); }
      finally { await decoder.close(); }
      const offline = new OfflineAudioContext(1, Math.max(1, Math.min(30, decoded.duration) * 16000 | 0), 16000);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start();
      const mono = (await offline.startRendering()).getChannelData(0);
      pcm = new Int16Array(mono.length);
      for (let i = 0; i < mono.length; i++) pcm[i] = Math.max(-1, Math.min(1, mono[i])) * 32767;
    }
    if (audio !== recording || recording.cancelled) return;
    const words = await bridge.transcribe(pcm.buffer);
    if (words && !recording.cancelled) {
      if (recording.hotkey) spokenPending = words;
      else { $('question').value = words; $('question').focus(); }
    }
  } catch {
    text($('error'), 'The recording could not be read. Try again or type your question.');
    $('error').hidden = false;
  } finally {
    if (audio === recording) {
      audio = null;
      await bridge.microphone(false);
      maybeSubmitSpokenQuestion();
    }
  }
}
function animateAudio(recording) {
  const bars = [...$('wave').children];
  const bytes = new Uint8Array(recording.analyser.fftSize);
  recording.analyser.getByteTimeDomainData(bytes);
  let peak = 0;
  for (const byte of bytes) peak = Math.max(peak, Math.abs(byte - 128));
  bars.forEach((bar, index) => {
    const strength = .14 + Math.min(.85, peak / 48) * (1 - Math.abs(index - 4) * .16);
    bar.style.transform = 'scaleY(' + strength + ')';
  });
  recording.animation = requestAnimationFrame(() => animateAudio(recording));
}
$('record').addEventListener('click', () => {
  if (audio?.recorder?.state === 'recording') {
    if (!audio.hotkey) audio.recorder.stop();
    return;
  }
  if (audio?.streaming && !audio.hotkey) { stopStreaming(audio); return; }
  void startMic(false);
});
async function startMic(hotkey) {
  if (audio) return;
  const recording = { chunks: [], cancelled: false, processing: false, hotkey };
  audio = recording;
  try {
    if (!hotkey && !await bridge.microphone(true)) { audio = null; return; }
    recording.granted = true;
    if (state?.microphone !== sender || audio !== recording) {
      cancelMic();
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: false, audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (recording.cancelled || audio !== recording) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    recording.stream = stream;
    if (state.streamingAvailable) {
      recording.streaming = true;
      recording.pcmChunks = [];
      recording.pcmLength = 0;
      recording.context = new AudioContext({ sampleRate: 16000 });
      recording.source = recording.context.createMediaStreamSource(stream);
      recording.processor = recording.context.createScriptProcessor(2048, 1, 1);
      recording.processor.onaudioprocess = event => {
        if (recording.stopped || recording.cancelled || audio !== recording) return;
        const samples = event.inputBuffer.getChannelData(0);
        const chunk = Int16Array.from(samples, value => Math.max(-1, Math.min(1, value)) * 32767);
        recording.pcmChunks.push(chunk);
        recording.pcmLength += chunk.length;
        bridge.audioChunk(chunk.buffer);
      };
      recording.source.connect(recording.processor);
      recording.processor.connect(recording.context.destination);
    } else {
      recording.recorder = new MediaRecorder(stream);
      recording.recorder.addEventListener('dataavailable', event => {
        if (event.data.size) recording.chunks.push(event.data);
      });
      recording.recorder.addEventListener('stop', () => void stopped(recording), { once: true });
      recording.recorder.addEventListener('error', cancelMic, { once: true });
      recording.recorder.start();
    }
    recording.timer = setTimeout(() => {
      if (hotkey && !recording.released) cancelMic();
      else if (recording.recorder?.state === 'recording') recording.recorder.stop();
      else if (recording.streaming) stopStreaming(recording);
    }, 30000);
    if (!state.settings.reducedMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      recording.context ??= new AudioContext();
      recording.analyser = recording.context.createAnalyser();
      recording.context.createMediaStreamSource(stream).connect(recording.analyser);
      animateAudio(recording);
    }
  } catch {
    cancelMic();
    text($('error'), 'The microphone is unavailable. Check Windows microphone access or type your question.');
    $('error').hidden = false;
  }
}
window.addEventListener('pagehide', cancelMic);
window.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!$('capture-options').hidden) showOptions('capture-options', false);
  else if (audio || !$('stop').hidden) { cancelMic(); invoke(bridge.stop()); }
  else if (isNotch && isExpanded) invoke(bridge.window('dismiss'));
});
systemTheme.addEventListener('change', renderTheme);
bridge.onState(apply);
bridge.onToken(({ text: chunk }) => {
  activeParagraph().append(document.createTextNode(chunk));
  scrollConversation();
});
invoke(bridge.state().then(apply));
