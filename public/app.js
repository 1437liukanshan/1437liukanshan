const $ = selector => document.querySelector(selector);
let token = localStorage.getItem('liukanshan-session');
let scene = 'campus';
let busy = false;
let ready = false;
let retry = null;
let loadVersion = 0;

function status(text, error = false) {
  $('#status').textContent = text;
  $('#status').classList.toggle('error', error);
}
function controls() {
  $('#input').disabled = busy || !ready;
  $('#send').disabled = busy || !ready;
  $('#clear').disabled = busy || !ready;
  document.querySelectorAll('.scene').forEach(button => { button.disabled = busy || !ready; });
}
async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Session-Token': token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error?.message || '请求失败');
    error.code = result.error?.code;
    throw error;
  }
  return result;
}
async function newSession() {
  token = (await api('/api/sessions', 'POST', {})).sessionToken;
  localStorage.setItem('liukanshan-session', token);
}
function bubble(who, text) {
  const element = document.createElement('div');
  element.className = `bubble ${who}`;
  const label = document.createElement('span');
  label.className = 'name';
  label.textContent = who === 'user' ? '你' : '刘看山';
  element.append(label, document.createTextNode(text));
  $('#messages').append(element);
}
async function history() {
  const version = ++loadVersion;
  let data;
  try { data = await api(`/api/history?scene=${scene}`); }
  catch (error) {
    if (!['SESSION_INVALID', 'SESSION_EXPIRED'].includes(error.code)) throw error;
    await newSession();
    data = await api(`/api/history?scene=${scene}`);
  }
  if (version !== loadVersion) return;
  $('#messages').replaceChildren();
  for (const turn of data.turns) {
    bubble('user', turn.user);
    bubble('assistant', turn.assistant);
  }
  if (!data.turns.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '这个场景里，还没有说过话。\n从一句“你好”开始吧。';
    $('#messages').append(empty);
  }
  $('#messages').scrollTop = $('#messages').scrollHeight;
}
document.querySelectorAll('.scene').forEach(button => {
  button.addEventListener('click', async () => {
    if (busy || scene === button.dataset.scene) return;
    busy = true; controls();
    scene = button.dataset.scene;
    retry = null;
    document.querySelectorAll('.scene').forEach(b => {
      b.classList.toggle('selected', b === button);
      b.setAttribute('aria-pressed', String(b === button));
    });
    try { await history(); status('已切换场景，聊天记录独立保存。'); }
    catch (error) { status(error.message, true); }
    finally { busy = false; controls(); }
  });
});
$('#clear').addEventListener('click', async () => {
  if (!confirm('清空当前场景的聊天记录？其他场景不受影响。')) return;
  busy = true; controls();
  try {
    await api(`/api/history?scene=${scene}`, 'DELETE');
    retry = null;
    await history();
    status('已清空当前场景。');
  } catch (error) { status(error.message, true); }
  finally { busy = false; controls(); }
});
$('#chat').addEventListener('submit', async event => {
  event.preventDefault();
  const message = $('#input').value.trim();
  if (busy || !ready || !message) return;
  const requestId = retry?.message === message && retry.scene === scene
    ? retry.requestId : crypto.randomUUID();
  retry = { message, scene, requestId };
  busy = true; controls(); status('刘看山正在想怎么回应……');
  try {
    const result = await api('/api/chat', 'POST', retry);
    $('#input').value = '';
    retry = null;
    await history();
    status(result.provider === 'mock' ? '模拟模式：固定文案，仅用于接口测试。' : '回复已保存，24 小时后到期。');
  } catch (error) {
    if (['SESSION_INVALID', 'SESSION_EXPIRED'].includes(error.code)) {
      try { await newSession(); await history(); } catch { /* Original error remains visible. */ }
    }
    status(error.message, true);
  } finally { busy = false; controls(); $('#input').focus(); }
});
$('#input').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#chat').requestSubmit();
  }
});
async function boot() {
  controls();
  try {
    const health = await api('/api/health');
    $('#mode').textContent = health.provider === 'mock' ? '模拟模式 · 无 API 调用' : '真实模型模式';
    if (!token) await newSession();
    await history();
    ready = true;
    status(health.provider === 'mock' ? '固定文案仅验证接口；配置密钥后可切换真实模型。' : '已连接本地服务；模型是否可用以实际发送结果为准。');
  } catch (error) { status(`${error.message}，请确认服务运行后刷新页面。`, true); }
  controls();
}
boot();
// Do not leave expired records visible in an open page; only local HTTP is queried.
setInterval(() => {
  if (ready && !busy && document.visibilityState === 'visible') {
    history().catch(error => status(error.message, true));
  }
}, 60000);
