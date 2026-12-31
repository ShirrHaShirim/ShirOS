const ticket = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const form = document.querySelector('form');
const statusLine = document.querySelector('#status');
const button = form.querySelector('button');
const password = document.querySelector('#passwd');
const actions = {
  passkey: '获取本小时的 PassKey', list: '查看目录', save: '保存条目',
  read: '读取条目', delete: '删除条目'
};

async function request(headers = {}) {
  const response = await fetch('/private-confirm/' + encodeURIComponent(ticket), {
    method: 'POST', headers: {'X-Shiros-Approval': '1', ...headers}, cache: 'no-store'
  });
  if (!response.ok) throw Error(response.status === 403 ? '密码有误' : '请求已失效');
  return response.json();
}

request().then(([client, action, target]) => {
  document.querySelector('#client').textContent = ({chatgpt: 'ChatGPT', codex: 'Codex'})[client] || client;
  document.querySelector('#action').textContent = actions[action] || action;
  document.querySelector('#target').textContent = target;
  document.querySelector('#target-row').hidden = !target;
  document.querySelector('#detail').hidden = false;
  form.hidden = false;
  statusLine.textContent = '';
}).catch(error => { statusLine.textContent = error.message; });

form.onsubmit = async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  try {
    const bytes = new TextEncoder().encode(password.value);
    await request({'X-Passwd': btoa(String.fromCharCode(...bytes))});
    form.hidden = true;
    statusLine.textContent = '已同意。请回到聊天继续。';
  } catch (error) {
    statusLine.textContent = error.message;
    password.focus();
  } finally {
    form.reset();
    button.disabled = false;
  }
};
