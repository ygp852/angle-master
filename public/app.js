const appEl = document.getElementById('app');
const toastEl = document.getElementById('toast');
const modalRoot = document.getElementById('modal-root');

const SAMPLE_ROSTER = [
  '1. 林风 1001',
  '2. 苏晴 1002',
  '3. 陈默 1003',
  '4. 周小满 1004',
  '5. 阿哲 1005',
  '6. 鹿鸣 1006',
  '7. 沈悦 1007',
  '8. 老K 1008',
  '9. 夏至 1009',
  '10. 顾川 1010',
  '11. 安安 1011',
  '12. 大山 1012'
].join('\n');

const state = {
  roomId: new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '',
  room: null,
  privateView: null,
  memberToken: '',
  leaderToken: '',
  adminView: null,
  showAdminPairings: false,
  tab: 'my', // 'my' | 'plaza' | 'reveal'
  plazaFilter: 'all', // 'all' | 'wished' | 'hot'
  plazaSearch: '',
  clientKey: getOrCreateClientKey(),
  createdRoomSummary: null
};

function getOrCreateClientKey() {
  let k = localStorage.getItem('am_client_key');
  if (!k) {
    k = 'ck_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('am_client_key', k);
  }
  return k;
}

function getStoredMemberToken(roomId) {
  return localStorage.getItem(`am_member_${roomId}`) || '';
}

function setStoredMemberToken(roomId, token) {
  if (token) localStorage.setItem(`am_member_${roomId}`, token);
  else localStorage.removeItem(`am_member_${roomId}`);
  state.memberToken = token || '';
}

function getStoredLeaderToken(roomId) {
  return localStorage.getItem(`am_leader_${roomId}`) || '';
}

function setStoredLeaderToken(roomId, token) {
  if (token) localStorage.setItem(`am_leader_${roomId}`, token);
  else localStorage.removeItem(`am_leader_${roomId}`);
  state.leaderToken = token || '';
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function api(url, { method = 'GET', body = null, memberToken = '', leaderToken = '' } = {}) {
  const headers = {};
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (memberToken) headers['x-member-token'] = memberToken;
  if (leaderToken) headers['x-leader-token'] = leaderToken;

  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

function openModal(html) {
  modalRoot.innerHTML = `<div class="modal-sheet">${html}</div>`;
  modalRoot.classList.remove('hidden');
  modalRoot.onclick = (e) => {
    if (e.target === modalRoot) closeModal();
  };
}

function closeModal() {
  modalRoot.classList.add('hidden');
  modalRoot.innerHTML = '';
}

function roomUrl(roomId) {
  return `${window.location.origin}/?room=${roomId}`;
}

async function copyText(text, successMsg = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    prompt('请长按复制下方内容：', text);
  }
}

async function loadRoomData() {
  if (!state.roomId) {
    render();
    return;
  }
  state.memberToken = getStoredMemberToken(state.roomId);
  state.leaderToken = getStoredLeaderToken(state.roomId);

  try {
    const pub = await api(`/api/rooms/${state.roomId}`);
    state.room = pub.room;
    localStorage.setItem(`am_cache_room_${state.roomId}`, JSON.stringify(pub.room));

    if (state.memberToken) {
      try {
        const meRes = await api(`/api/rooms/${state.roomId}/me`, { memberToken: state.memberToken });
        state.privateView = meRes.privateView;
        localStorage.setItem(`am_cache_me_${state.roomId}`, JSON.stringify(meRes.privateView));
      } catch {
        setStoredMemberToken(state.roomId, '');
        state.privateView = null;
      }
    } else {
      state.privateView = null;
    }
  } catch (err) {
    // Weak network fallback from local cache
    const cachedRoom = localStorage.getItem(`am_cache_room_${state.roomId}`);
    const cachedMe = localStorage.getItem(`am_cache_me_${state.roomId}`);
    if (cachedRoom) {
      state.room = JSON.parse(cachedRoom);
      state.privateView = cachedMe ? JSON.parse(cachedMe) : null;
      showToast('当前离线，正在显示本地缓存的任务数据');
    } else {
      state.room = null;
      showToast(err.message);
    }
  }
  render();
}

function renderLanding() {
  const created = state.createdRoomSummary;
  appEl.innerHTML = `
    <div class="page-body">
      <div class="hero-banner">
        <span class="tag-pill">🏔️ 徒步破冰日抛局 · 免注册</span>
        <h1>天使与主人</h1>
        <p>大循环杜绝小圈子 · 愿望公开去捣乱 · 配对只有自己知道 · 领队一键退人补环</p>
      </div>

      ${created ? `
        <div class="card" style="border: 2px solid var(--pine); background: var(--pine-soft);">
          <div class="card-head">
            <h2 class="card-title">🎉 已开局：${escapeHtml(created.title)}</h2>
            <span class="badge badge-pine">房间码 ${created.roomId}</span>
          </div>
          <p class="muted" style="margin: 0 0 10px;">把这个链接直接发到徒步微信群，所有人点同一个链接就能认领任务：</p>
          <input type="text" readonly value="${escapeHtml(roomUrl(created.roomId))}" id="created-link-input" style="margin-bottom: 10px;" />
          <div class="row">
            <button class="btn btn-primary" id="btn-copy-created" style="flex:1;">复制群链接</button>
            <button class="btn btn-terra" id="btn-enter-created" style="flex:1;">进入活动页</button>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">开启一条新徒步线</h2>
          <button class="btn btn-sm btn-soft" id="btn-fill-sample" type="button">填入 12 人示例</button>
        </div>

        <form id="create-room-form">
          <div class="field">
            <label>徒步路线 / 期数</label>
            <input type="text" id="input-title" placeholder="例如：12.20 莫干山环线" required />
          </div>

          <div class="field">
            <label>领队管理口令（4–8 位数字，用于补环/揭晓）</label>
            <input type="tel" id="input-leader-pin" value="8888" maxlength="8" pattern="\\d{4,8}" required />
          </div>

          <div class="field">
            <label>配对模式</label>
            <div class="mode-grid">
              <button type="button" class="mode-option active" data-mode="single_cycle">
                <strong>单一大循环（推荐）</strong>
                <span>全团串成一个唯一大环，零小圈子</span>
              </button>
              <button type="button" class="mode-option" data-mode="no_mutual">
                <strong>随机防互抽</strong>
                <span>允许≥3人子环，绝不自抽或互抽</span>
              </button>
            </div>
          </div>

          <div class="field">
            <label>团员名单（支持直接粘贴微信群接龙）</label>
            <textarea id="input-roster" placeholder="每行一个人，例如：&#10;1. 张三&#10;2. 李四 8821（可选加4位核验尾号防错领）" required></textarea>
            <span class="muted">提示：名字后带 4 位数字（如「张三 8821」）可防队友手滑点错别人名字；不填尾号也能直接认领。</span>
          </div>

          <button type="submit" class="btn btn-primary btn-block" id="btn-create-submit">生成日抛链接并自动配对</button>
        </form>
      </div>

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">已有房间码？直接进入</h2>
        </div>
        <div class="row">
          <input type="text" id="input-join-code" placeholder="输入 6 位房间码（如 A7K9M2）" style="text-transform: uppercase;" />
          <button class="btn btn-soft" id="btn-join-code" type="button" style="flex-shrink:0;">进入</button>
        </div>
      </div>
    </div>
  `;

  let selectedMode = 'single_cycle';
  appEl.querySelectorAll('.mode-option').forEach((btn) => {
    btn.onclick = () => {
      appEl.querySelectorAll('.mode-option').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMode = btn.dataset.mode;
    };
  });

  document.getElementById('btn-fill-sample').onclick = () => {
    document.getElementById('input-title').value = '周末·徽杭古道轻装线';
    document.getElementById('input-roster').value = SAMPLE_ROSTER;
    showToast('已填入 12 人示例名单（含核验尾号 1001–1012）');
  };

  document.getElementById('create-room-form').onsubmit = async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('btn-create-submit');
    submitBtn.disabled = true;
    try {
      const res = await api('/api/rooms', {
        method: 'POST',
        body: {
          title: document.getElementById('input-title').value,
          leaderPin: document.getElementById('input-leader-pin').value,
          rosterText: document.getElementById('input-roster').value,
          mode: selectedMode
        }
      });
      setStoredLeaderToken(res.roomId, res.leaderToken);
      state.createdRoomSummary = { roomId: res.roomId, title: res.room.title };
      showToast('开局成功！群链接已生成');
      renderLanding();
    } catch (err) {
      showToast(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  };

  if (created) {
    document.getElementById('btn-copy-created').onclick = () => {
      copyText(
        `🏔️ ${created.title}「天使与主人」开局啦！点开链接选自己名字认领你的主人并写愿望：${roomUrl(created.roomId)}`,
        '群链接与邀请文案已复制'
      );
    };
    document.getElementById('btn-enter-created').onclick = () => {
      window.history.pushState({}, '', `/?room=${created.roomId}`);
      state.roomId = created.roomId;
      state.createdRoomSummary = null;
      loadRoomData();
    };
  }

  document.getElementById('btn-join-code').onclick = () => {
    const code = document.getElementById('input-join-code').value.trim().toUpperCase();
    if (!code) return showToast('请输入房间码');
    window.history.pushState({}, '', `/?room=${code}`);
    state.roomId = code;
    loadRoomData();
  };
}

function renderTopbar() {
  const r = state.room;
  const me = state.privateView?.me;
  return `
    <header class="topbar">
      <div class="topbar-title-wrap">
        <div class="topbar-kicker">${r ? (r.revealed ? '🎉 已揭晓谜底' : '🏔️ 守护进行中') : '天使与主人'} · ${state.roomId}</div>
        <div class="topbar-title">${escapeHtml(r?.title || '未找到活动')}</div>
      </div>
      <div class="topbar-actions">
        ${me ? `<button class="btn btn-sm btn-pine-soft" id="btn-switch-user">我是 ${escapeHtml(me.name)} ▾</button>` : ''}
        <button class="btn btn-sm btn-soft" id="btn-open-admin">领队管理</button>
      </div>
    </header>
  `;
}

function renderClaimGate() {
  const r = state.room;
  const stats = r.stats;
  return `
    ${renderTopbar()}
    <div class="page-body">
      <div class="stats-strip">
        <div class="stat-box"><strong>${stats.claimedCount}/${stats.activeCount}</strong><span>已认领身份</span></div>
        <div class="stat-box"><strong>${stats.totalWishes}</strong><span>已许愿望数</span></div>
        <div class="stat-box"><strong>${r.mode === 'single_cycle' ? '大循环' : '防互抽'}</strong><span>配对模式</span></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">点你的名字认领任务</h2>
          <button class="btn btn-sm btn-outline" id="btn-copy-room-link">复制群链接</button>
        </div>
        <p class="muted" style="margin: 0 0 12px;">
          首次进入需自设 4 位数字口令，之后只有你自己能看到「你的主人是谁」。<strong>请务必点本人名字！</strong>
        </p>

        <div class="member-grid">
          ${r.members.map((m) => `
            <button
              type="button"
              class="member-chip ${m.status === 'dropped' ? 'dropped' : m.claimed ? 'claimed' : ''}"
              data-member-id="${m.id}"
              ${m.status === 'dropped' ? 'disabled' : ''}
            >
              <span class="member-chip-name">${escapeHtml(m.name)}</span>
              <span class="member-chip-sub">
                ${m.status === 'dropped' ? '已退出' : m.claimed ? '🔒 已认领' : '点我认领'}
              </span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="row" style="justify-content:center;">
        <button class="btn btn-sm btn-outline" id="btn-back-home">← 我要新建另一个徒步局</button>
      </div>
    </div>
  `;
}

function renderMyTab() {
  const r = state.room;
  const pv = state.privateView;
  const me = pv.me;
  const master = pv.master;

  return `
    <div class="page-body">
      ${me.reassignedNotice ? `
        <div class="notice-banner">
          <span>⚠️ ${escapeHtml(me.reassignedNotice)}</span>
          <button class="btn btn-sm btn-soft" id="btn-ack-notice" style="flex-shrink:0;">知道了</button>
        </div>
      ` : ''}

      <div class="card-pine">
        <div class="row-between">
          <span class="tag-pill">🤫 仅你本人可见 · 严禁剧透</span>
          <button class="btn btn-sm" id="btn-offline-card" style="background:rgba(255,255,255,0.18); color:#fff;">截屏防断网卡</button>
        </div>
        <div class="muted" style="margin-top:10px;">你的守护对象（主人）是：</div>
        <div class="master-name-big">${master ? escapeHtml(master.name) : '暂未分配'}</div>

        ${master ? (
          master.wishes.length > 0 ? master.wishes.map((w) => `
            <div class="wish-row">
              <div class="wish-row-text ${w.completedByMe ? 'done' : ''}">${escapeHtml(w.text)}</div>
              <button class="wish-check-btn ${w.completedByMe ? 'done' : ''}" data-toggle-master-wish="${w.id}">
                ${w.completedByMe ? '✓ 已完成' : '标记完成'}
              </button>
            </div>
          `).join('') : '<p class="muted" style="margin:0 0 10px;">TA 还没填写愿望，可以先去愿望广场看看，或者用下面的匿名小纸条提醒 TA 许愿！</p>'
        ) : ''}

        ${master && !r.revealed ? `
          <form id="form-secret-note" style="margin-top: 12px;">
            <div class="row">
              <input type="text" id="input-secret-note" placeholder="偷偷给 ${escapeHtml(master.name)} 留一句匿名线索（不显你名字）" maxlength="80" style="background:rgba(255,255,255,0.95);" />
              <button class="btn btn-terra" type="submit" style="flex-shrink:0;">发送</button>
            </div>
          </form>
        ` : ''}

        ${pv.sentNotes.length > 0 ? `
          <div style="margin-top:10px;">
            <div class="muted" style="font-size:12px;">我发给 TA 的匿名纸条：</div>
            ${pv.sentNotes.map((n) => `<div class="secret-note-card">“${escapeHtml(n.text)}”</div>`).join('')}
          </div>
        ` : ''}
      </div>

      ${pv.receivedNotes.length > 0 ? `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">💌 神秘天使给你递的小纸条</h2>
            <span class="badge badge-pine">${pv.receivedNotes.length} 条</span>
          </div>
          ${pv.receivedNotes.map((n) => `
            <div class="my-wish-item" style="background: var(--pine-soft); border-color: #C7DFD1;">
              <div>“${escapeHtml(n.text)}”</div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">✨ 我的愿望清单（${pv.myWishes.length}/3）</h2>
          ${!r.revealed && pv.myWishes.length < 3 ? `<button class="btn btn-sm btn-pine-soft" id="btn-random-wish">🎲 来个灵感</button>` : ''}
        </div>
        <p class="muted" style="margin:0 0 10px;">你的愿望会公开展示在「愿望广场」（不会显示谁是你的天使），方便大家暗中帮你或来捣乱。</p>

        ${pv.myWishes.length === 0 ? '<p class="muted">还没有写愿望，快填 1~3 个好玩的徒步小愿望吧！</p>' : ''}
        ${pv.myWishes.map((w, idx) => `
          <div class="my-wish-item">
            <div class="row-between">
              <strong>愿望 ${idx + 1}</strong>
              <div class="row">
                <span class="badge badge-terra">🎭 ${w.assistCount} 人助攻</span>
                ${!r.revealed ? `<button class="btn btn-sm btn-danger-soft" data-delete-wish="${w.id}">删除</button>` : ''}
              </div>
            </div>
            <div style="margin-top:4px; font-size:14.5px;">${escapeHtml(w.text)}</div>
          </div>
        `).join('')}

        ${!r.revealed && pv.myWishes.length < 3 ? `
          <form id="form-add-wish" style="margin-top:10px;">
            <div class="row">
              <input type="text" id="input-new-wish" placeholder="例如：山顶请我喝一杯热奶茶 / 学三声鸡叫" maxlength="60" required />
              <button class="btn btn-primary" type="submit" style="flex-shrink:0;">添加</button>
            </div>
          </form>
        ` : ''}
      </div>
    </div>
  `;
}

function renderPlazaTab() {
  const r = state.room;
  const activeMembers = r.members.filter((m) => m.status === 'active');
  const wishesByOwner = new Map();
  for (const w of r.wishes) {
    if (!wishesByOwner.has(w.ownerId)) wishesByOwner.set(w.ownerId, []);
    wishesByOwner.get(w.ownerId).push(w);
  }

  let list = activeMembers.map((m) => {
    const mw = wishesByOwner.get(m.id) || [];
    const maxAssist = mw.reduce((acc, w) => acc + (w.assistCount || 0), 0);
    return { member: m, wishes: mw, maxAssist };
  });

  if (state.plazaSearch.trim()) {
    const q = state.plazaSearch.trim().toLowerCase();
    list = list.filter((item) =>
      item.member.name.toLowerCase().includes(q) ||
      item.wishes.some((w) => w.text.toLowerCase().includes(q))
    );
  }
  if (state.plazaFilter === 'wished') {
    list = list.filter((item) => item.wishes.length > 0);
  } else if (state.plazaFilter === 'hot') {
    list = list.filter((item) => item.wishes.length > 0).sort((a, b) => b.maxAssist - a.maxAssist);
  }

  return `
    <div class="page-body">
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">🎭 公共愿望广场（烟雾弹区）</h2>
          <span class="badge badge-pine">只看愿望 · 不漏配对</span>
        </div>
        <p class="muted" style="margin:0 0 10px;">
          你可以帮任意队友实现愿望或去“捣乱打卡”，人越多越分不清谁才是真天使！
        </p>
        <input type="text" id="input-plaza-search" placeholder="搜队友名字或愿望关键词…" value="${escapeHtml(state.plazaSearch)}" style="margin-bottom:10px;" />
        <div class="row wrap">
          <button class="btn btn-sm ${state.plazaFilter === 'all' ? 'btn-primary' : 'btn-soft'}" data-filter="all">全部 (${activeMembers.length})</button>
          <button class="btn btn-sm ${state.plazaFilter === 'wished' ? 'btn-primary' : 'btn-soft'}" data-filter="wished">已许愿 (${r.stats.wishedMemberCount})</button>
          <button class="btn btn-sm ${state.plazaFilter === 'hot' ? 'btn-primary' : 'btn-soft'}" data-filter="hot">热度排行</button>
        </div>
      </div>

      ${list.length === 0 ? '<div class="card"><p class="muted" style="margin:0;">暂无符合条件的愿望</p></div>' : ''}

      ${list.map(({ member, wishes }) => `
        <div class="card">
          <div class="row-between">
            <strong style="font-size:16px;">${escapeHtml(member.name)} 的愿望</strong>
            <span class="badge ${wishes.length > 0 ? 'badge-pine' : 'badge-gray'}">
              ${wishes.length > 0 ? `${wishes.length} 个愿望` : '暂未许愿'}
            </span>
          </div>

          ${wishes.length === 0 ? '<p class="muted" style="margin:8px 0 0;">TA 还没写愿望，快在群里催一催～</p>' : ''}

          ${wishes.map((w) => `
            <div class="plaza-wish">
              <div style="font-size:14.5px; font-weight:600;">${escapeHtml(w.text)}</div>
              <div class="row-between" style="margin-top:8px;">
                <button class="btn btn-sm btn-terra" data-assist-wish="${w.id}" ${r.revealed ? 'disabled' : ''}>
                  🎭 助攻/捣乱 +1（${w.assistCount}）
                </button>
                ${!r.revealed ? `<button class="btn btn-sm btn-soft" data-open-comment="${w.id}" data-owner-name="${escapeHtml(member.name)}">💬 匿名起哄 (${w.comments.length})</button>` : ''}
              </div>
              ${w.comments.length > 0 ? `
                <div class="comment-list">
                  ${w.comments.map((c) => `
                    <div class="comment-item">
                      <span class="comment-alias">${escapeHtml(c.alias)}：</span>${escapeHtml(c.text)}
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `).join('')}
        </div>
      `).join('')}
    </div>
  `;
}

function renderRevealTab() {
  const r = state.room;
  const pv = state.privateView;
  const me = pv.me;
  const activeChoices = r.members.filter((m) => m.status === 'active' && m.id !== me.id);

  if (!r.revealed) {
    return `
      <div class="page-body">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">🕵️ 猜猜谁是我的天使？</h2>
            <span class="badge badge-amber">${r.stats.guessCount}/${r.stats.activeCount} 人已猜</span>
          </div>
          <p class="muted" style="margin:0 0 12px;">
            收官聚餐或返程大巴上揭晓前，先把你的猜测锁在这里，看看谁才是真正的福尔摩斯！
          </p>

          <form id="form-guess">
            <div class="field">
              <label>我觉得我的天使是</label>
              <select id="select-guess" required>
                <option value="">-- 请选择一位队友 --</option>
                ${activeChoices.map((m) => `
                  <option value="${m.id}" ${pv.myGuess.guessAngelId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>
                `).join('')}
              </select>
            </div>
            <div class="field">
              <label>破案理由（选填）</label>
              <input type="text" id="input-guess-reason" placeholder="例如：在垭口只有他塞给我一颗糖还偷笑" value="${escapeHtml(pv.myGuess.guessReason)}" maxlength="80" />
            </div>
            <button class="btn btn-primary btn-block" type="submit">保存我的猜测</button>
          </form>

          ${pv.myGuess.guessAngelId ? `
            <div class="notice-banner" style="margin-top:12px; background:var(--pine-soft); border-color:#C7DFD1; color:var(--pine);">
              <span>当前已锁定猜测：<strong>${escapeHtml(pv.myGuess.guessAngelName)}</strong></span>
            </div>
          ` : ''}
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:6px;">等待领队一键揭晓</h3>
          <p class="muted" style="margin:0;">领队在右上角「领队管理」点击全员揭晓后，这里会自动亮出全团大循环关系图和猜对榜单。</p>
        </div>
      </div>
    `;
  }

  const rd = r.revealData;
  const allRows = rd.cycles.flat();
  const myRow = allRows.find((row) => row.id === me.id);

  return `
    <div class="page-body">
      ${myRow ? `
        <div class="card-pine">
          <span class="tag-pill">🎉 谜底已揭晓</span>
          <div style="margin-top:10px; font-size:15px;">
            你的真正天使是：<strong style="font-size:22px; color:#9FE0B8;">${escapeHtml(myRow.angelName)}</strong>
          </div>
          <div style="margin-top:6px; font-size:14px;">
            你守护的主人是：<strong>${escapeHtml(myRow.masterName)}</strong>
          </div>
          <div style="margin-top:8px; font-size:13.5px; color:#D2E5DA;">
            你的猜测：${escapeHtml(myRow.guessName)} → ${myRow.guessedCorrectly ? '✅ 恭喜猜中！直觉神准！' : '😄 差点就中了，烟雾弹太强！'}
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">🏆 本场趣味榜单</h2>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>🕵️‍♀️ 福尔摩斯（猜对天使的队员）</label>
          <div class="muted">${rd.awards.detectives.length > 0 ? rd.awards.detectives.map(escapeHtml).join('、') : '全团潜伏太深，无人猜对！'}</div>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>🔥 愿望广场人气王</label>
          <div class="muted">${rd.awards.topWishes.length > 0 ? rd.awards.topWishes.map((w) => `${escapeHtml(w.ownerName)}「${escapeHtml(w.text)}」(${w.assistCount}助攻)`).join('；') : '暂无助攻记录'}</div>
        </div>
      </div>

      ${rd.cycles.map((chain, idx) => `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">🔗 守护大圆环 ${rd.cycles.length > 1 ? `#${idx + 1}` : ''}（共 ${chain.length} 人）</h2>
          </div>
          <div class="chain-list">
            ${chain.map((node) => `
              <div class="chain-node">
                <div>
                  <strong>${escapeHtml(node.name)}</strong>
                  <span class="muted"> 守护 → </span>
                  <strong style="color:var(--pine);">${escapeHtml(node.masterName)}</strong>
                </div>
                <span class="badge ${node.guessedCorrectly ? 'badge-pine' : 'badge-gray'}">
                  ${node.guessedCorrectly ? '猜中' : `猜:${escapeHtml(node.guessName)}`}
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      `).join('')}

      ${rd.repairLogs.length > 0 ? `
        <div class="card">
          <h3 class="card-title" style="margin-bottom:8px;">📜 途中调整日志</h3>
          ${rd.repairLogs.map((l) => `<p class="muted" style="margin:4px 0;">• ${escapeHtml(l.summary)}</p>`).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function renderRoom() {
  if (!state.room) {
    appEl.innerHTML = `
      ${renderTopbar()}
      <div class="page-body">
        <div class="card">
          <h2 class="card-title">未找到该徒步局</h2>
          <p class="muted">房间码 ${escapeHtml(state.roomId)} 不存在或已被领队销毁。</p>
          <button class="btn btn-primary btn-block" id="btn-back-home">返回首页开一局</button>
        </div>
      </div>
    `;
    document.getElementById('btn-back-home').onclick = () => {
      window.history.pushState({}, '', '/');
      state.roomId = '';
      render();
    };
    bindTopbarEvents();
    return;
  }

  if (!state.privateView) {
    appEl.innerHTML = renderClaimGate();
    bindTopbarEvents();
    bindClaimGateEvents();
    return;
  }

  let bodyHtml = '';
  if (state.tab === 'my') bodyHtml = renderMyTab();
  else if (state.tab === 'plaza') bodyHtml = renderPlazaTab();
  else bodyHtml = renderRevealTab();

  appEl.innerHTML = `
    ${renderTopbar()}
    ${bodyHtml}
    <nav class="bottom-nav">
      <button class="nav-item ${state.tab === 'my' ? 'active' : ''}" data-tab="my">
        <span class="nav-icon">🤫</span>
        <span>我的任务</span>
      </button>
      <button class="nav-item ${state.tab === 'plaza' ? 'active' : ''}" data-tab="plaza">
        <span class="nav-icon">🎭</span>
        <span>愿望广场</span>
      </button>
      <button class="nav-item ${state.tab === 'reveal' ? 'active' : ''}" data-tab="reveal">
        <span class="nav-icon">🕵️</span>
        <span>${state.room.revealed ? '揭晓图' : '猜猜看'}</span>
      </button>
    </nav>
  `;

  bindTopbarEvents();
  appEl.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      render();
    };
  });

  if (state.tab === 'my') bindMyTabEvents();
  else if (state.tab === 'plaza') bindPlazaTabEvents();
  else bindRevealTabEvents();
}

function bindTopbarEvents() {
  const switchBtn = document.getElementById('btn-switch-user');
  if (switchBtn) {
    switchBtn.onclick = () => {
      openModal(`
        <div class="card-head">
          <h3 class="card-title">切换身份</h3>
          <button class="btn btn-sm btn-soft" id="modal-close">关闭</button>
        </div>
        <p class="muted">退出当前「${escapeHtml(state.privateView.me.name)}」视图后，可以重新选名字并输入对应口令进入。</p>
        <div class="row">
          <button class="btn btn-outline" id="modal-cancel" style="flex:1;">取消</button>
          <button class="btn btn-primary" id="modal-confirm-switch" style="flex:1;">退出当前身份</button>
        </div>
      `);
      document.getElementById('modal-close').onclick = closeModal;
      document.getElementById('modal-cancel').onclick = closeModal;
      document.getElementById('modal-confirm-switch').onclick = () => {
        setStoredMemberToken(state.roomId, '');
        state.privateView = null;
        closeModal();
        render();
      };
    };
  }

  const adminBtn = document.getElementById('btn-open-admin');
  if (adminBtn) {
    adminBtn.onclick = openAdminModal;
  }
}

function bindClaimGateEvents() {
  const copyBtn = document.getElementById('btn-copy-room-link');
  if (copyBtn) {
    copyBtn.onclick = () => copyText(roomUrl(state.roomId), '活动链接已复制');
  }

  const backBtn = document.getElementById('btn-back-home');
  if (backBtn) {
    backBtn.onclick = () => {
      window.history.pushState({}, '', '/');
      state.roomId = '';
      state.room = null;
      state.privateView = null;
      render();
    };
  }

  appEl.querySelectorAll('.member-chip[data-member-id]').forEach((btn) => {
    btn.onclick = () => {
      const m = state.room.members.find((item) => item.id === btn.dataset.memberId);
      if (!m || m.status === 'dropped') return;

      openModal(`
        <div class="card-head">
          <h3 class="card-title">${m.claimed ? `验证进入：${escapeHtml(m.name)}` : `认领身份：${escapeHtml(m.name)}`}</h3>
          <button class="btn btn-sm btn-soft" id="modal-close">关闭</button>
        </div>
        ${!m.claimed ? `
          <div class="notice-banner" style="margin-bottom:12px;">
            <span>⚠️ 请确认你是 <strong>${escapeHtml(m.name)}</strong> 本人！点错看到他人任务需联系领队重置。</span>
          </div>
        ` : ''}
        <form id="form-claim">
          ${!m.claimed && m.hasVerifyCode ? `
            <div class="field">
              <label>领队预留核验尾号（4 位数字）</label>
              <input type="tel" id="input-verify-code" maxlength="4" pattern="\\d{4}" placeholder="输入领队导入的 4 位尾号" required />
            </div>
          ` : ''}
          <div class="field">
            <label>${m.claimed ? '输入你之前设的 4 位口令' : '请自设一个 4 位数字口令（防别人偷看）'}</label>
            <input type="tel" id="input-claim-pin" maxlength="4" pattern="\\d{4}" placeholder="例如 1234" required autofocus />
          </div>
          <button class="btn btn-primary btn-block" type="submit">${m.claimed ? '验证并进入' : '确认是我，查看我的主人'}</button>
        </form>
      `);
      document.getElementById('modal-close').onclick = closeModal;
      document.getElementById('form-claim').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const pin = document.getElementById('input-claim-pin').value;
          const verifyCode = document.getElementById('input-verify-code')?.value || '';
          const res = await api(`/api/rooms/${state.roomId}/claim`, {
            method: 'POST',
            body: { memberId: m.id, pin, verifyCode }
          });
          setStoredMemberToken(state.roomId, res.memberToken);
          state.privateView = res.privateView;
          closeModal();
          showToast(`欢迎 ${m.name}！`);
          await loadRoomData();
        } catch (err) {
          showToast(err.message);
        }
      };
    };
  });
}

function bindMyTabEvents() {
  const ackBtn = document.getElementById('btn-ack-notice');
  if (ackBtn) {
    ackBtn.onclick = async () => {
      const res = await api(`/api/rooms/${state.roomId}/me/notice-ack`, {
        method: 'POST',
        memberToken: state.memberToken
      });
      state.privateView = res.privateView;
      render();
    };
  }

  const offlineBtn = document.getElementById('btn-offline-card');
  if (offlineBtn) {
    offlineBtn.onclick = () => {
      const pv = state.privateView;
      openModal(`
        <div class="offline-card">
          <div class="muted">${escapeHtml(state.room.title)} · 离线备忘卡</div>
          <h2 style="margin:8px 0 4px;">我是 ${escapeHtml(pv.me.name)}</h2>
          <p class="muted" style="margin:0 0 12px;">我的守护对象（主人）是：</p>
          <div style="font-size:28px; font-weight:900; color:var(--pine); margin-bottom:12px;">${escapeHtml(pv.master?.name || '暂无')}</div>
          <div style="text-align:left; background:var(--bg); border-radius:12px; padding:12px; margin-bottom:12px;">
            <strong style="font-size:13px;">TA 的愿望：</strong>
            ${pv.master?.wishes?.length ? pv.master.wishes.map((w, i) => `<div style="margin-top:6px; font-size:13.5px;">${i + 1}. ${escapeHtml(w.text)}</div>`).join('') : '<div class="muted">暂未填写</div>'}
          </div>
          <p class="muted" style="font-size:12px;">山里容易没信号，建议现在直接手机截屏保存本页！</p>
          <button class="btn btn-primary btn-block" id="modal-close">关闭</button>
        </div>
      `);
      document.getElementById('modal-close').onclick = closeModal;
    };
  }

  appEl.querySelectorAll('[data-toggle-master-wish]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api(`/api/rooms/${state.roomId}/me/master-wishes/${btn.dataset.toggleMasterWish}/toggle`, {
          method: 'POST',
          memberToken: state.memberToken
        });
        state.privateView = res.privateView;
        render();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  const noteForm = document.getElementById('form-secret-note');
  if (noteForm) {
    noteForm.onsubmit = async (e) => {
      e.preventDefault();
      const input = document.getElementById('input-secret-note');
      if (!input.value.trim()) return;
      try {
        const res = await api(`/api/rooms/${state.roomId}/me/notes`, {
          method: 'POST',
          memberToken: state.memberToken,
          body: { text: input.value }
        });
        state.privateView = res.privateView;
        showToast('已匿名递出小纸条');
        render();
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  const randomWishBtn = document.getElementById('btn-random-wish');
  if (randomWishBtn) {
    randomWishBtn.onclick = () => {
      const presets = state.room.presetWishes || [];
      const existingTexts = new Set(state.privateView.myWishes.map((w) => w.text));
      const pool = presets.filter((p) => !existingTexts.has(p));
      const pick = (pool.length ? pool : presets)[Math.floor(Math.random() * (pool.length || presets.length))];
      const input = document.getElementById('input-new-wish');
      if (input && pick) input.value = pick;
    };
  }

  const addWishForm = document.getElementById('form-add-wish');
  if (addWishForm) {
    addWishForm.onsubmit = async (e) => {
      e.preventDefault();
      const input = document.getElementById('input-new-wish');
      try {
        const res = await api(`/api/rooms/${state.roomId}/me/wishes`, {
          method: 'POST',
          memberToken: state.memberToken,
          body: { text: input.value }
        });
        state.privateView = res.privateView;
        showToast('愿望已发布到愿望广场');
        await loadRoomData();
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  appEl.querySelectorAll('[data-delete-wish]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api(`/api/rooms/${state.roomId}/me/wishes/${btn.dataset.deleteWish}`, {
          method: 'DELETE',
          memberToken: state.memberToken
        });
        state.privateView = res.privateView;
        showToast('已删除愿望');
        await loadRoomData();
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

function bindPlazaTabEvents() {
  const searchInput = document.getElementById('input-plaza-search');
  if (searchInput) {
    searchInput.oninput = () => {
      state.plazaSearch = searchInput.value;
      render();
      const el = document.getElementById('input-plaza-search');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };
  }

  appEl.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.onclick = () => {
      state.plazaFilter = btn.dataset.filter;
      render();
    };
  });

  appEl.querySelectorAll('[data-assist-wish]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api(`/api/rooms/${state.roomId}/wishes/${btn.dataset.assistWish}/assist`, {
          method: 'POST',
          memberToken: state.memberToken,
          body: { clientKey: state.clientKey }
        });
        showToast(res.assisted ? '🎭 助攻/捣乱 +1！' : '已取消本次助攻');
        await loadRoomData();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  appEl.querySelectorAll('[data-open-comment]').forEach((btn) => {
    btn.onclick = () => {
      const wishId = btn.dataset.openComment;
      const ownerName = btn.dataset.ownerName;
      openModal(`
        <div class="card-head">
          <h3 class="card-title">💬 给 ${escapeHtml(ownerName)} 的愿望匿名起哄</h3>
          <button class="btn btn-sm btn-soft" id="modal-close">关闭</button>
        </div>
        <p class="muted">全员可见且默认匿名，用来放烟雾弹最爽！</p>
        <form id="form-comment">
          <div class="field">
            <label>起哄 / 捣乱内容</label>
            <input type="text" id="input-comment-text" placeholder="例如：这杯奶茶我提前占座了！" maxlength="80" required autofocus />
          </div>
          <div class="field">
            <label>马甲昵称（留空随机生成）</label>
            <input type="text" id="input-comment-alias" placeholder="例如：山顶递水侠" maxlength="16" />
          </div>
          <button class="btn btn-terra btn-block" type="submit">发送匿名留言</button>
        </form>
      `);
      document.getElementById('modal-close').onclick = closeModal;
      document.getElementById('form-comment').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api(`/api/rooms/${state.roomId}/wishes/${wishId}/comments`, {
            method: 'POST',
            body: {
              text: document.getElementById('input-comment-text').value,
              alias: document.getElementById('input-comment-alias').value
            }
          });
          closeModal();
          showToast('匿名起哄已发出！');
          await loadRoomData();
        } catch (err) {
          showToast(err.message);
        }
      };
    };
  });
}

function bindRevealTabEvents() {
  const guessForm = document.getElementById('form-guess');
  if (guessForm) {
    guessForm.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await api(`/api/rooms/${state.roomId}/me/guess`, {
          method: 'POST',
          memberToken: state.memberToken,
          body: {
            guessAngelId: document.getElementById('select-guess').value,
            guessReason: document.getElementById('input-guess-reason').value
          }
        });
        state.privateView = res.privateView;
        showToast('猜测已锁定！等领队揭晓');
        await loadRoomData();
      } catch (err) {
        showToast(err.message);
      }
    };
  }
}

async function openAdminModal() {
  if (!state.leaderToken) {
    openModal(`
      <div class="card-head">
        <h3 class="card-title">🛡️ 领队管理台验证</h3>
        <button class="btn btn-sm btn-soft" id="modal-close">关闭</button>
      </div>
      <p class="muted">请输入开局时设置的领队管理口令，用于处理中途退人补环、重置成员口令或全员揭晓。</p>
      <form id="form-admin-login">
        <div class="field">
          <label>领队管理口令</label>
          <input type="tel" id="input-admin-pin" maxlength="8" placeholder="输入领队口令" required autofocus />
        </div>
        <button class="btn btn-primary btn-block" type="submit">进入管理台</button>
      </form>
    `);
    document.getElementById('modal-close').onclick = closeModal;
    document.getElementById('form-admin-login').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await api(`/api/rooms/${state.roomId}/admin/login`, {
          method: 'POST',
          body: { leaderPin: document.getElementById('input-admin-pin').value }
        });
        setStoredLeaderToken(state.roomId, res.leaderToken);
        await refreshAdminModal();
      } catch (err) {
        showToast(err.message);
      }
    };
    return;
  }
  await refreshAdminModal();
}

async function refreshAdminModal() {
  try {
    const res = await api(`/api/rooms/${state.roomId}/admin`, { leaderToken: state.leaderToken });
    state.adminView = res.adminView;
    renderAdminSheet();
  } catch (err) {
    setStoredLeaderToken(state.roomId, '');
    showToast(err.message);
    openAdminModal();
  }
}

function renderAdminSheet() {
  const av = state.adminView;
  const ci = av.cyclesInfo;
  const unclaimedNames = av.members.filter((m) => m.status === 'active' && !m.claimed).map((m) => m.name);
  const healthy = !ci.hasSelfLoop && !ci.hasMutualDraw && !ci.hasBrokenLink;

  openModal(`
    <div class="card-head">
      <h3 class="card-title">🛡️ 领队管理台（${escapeHtml(av.roomId)}）</h3>
      <button class="btn btn-sm btn-soft" id="modal-close">关闭</button>
    </div>

    <div class="notice-banner" style="margin-bottom:12px; background:${healthy ? 'var(--pine-soft)' : '#FCEAE8'}; border-color:${healthy ? '#C7DFD1' : '#F3C0BB'}; color:${healthy ? 'var(--pine)' : 'var(--danger)'};">
      <span>${healthy ? `✅ 环路健康：当前 ${ci.activeCount} 人共 ${ci.cycleCount} 个闭环（零互抽、零断链）` : '⚠️ 检测到异常环路，请重新洗牌'}</span>
    </div>

    <div class="row wrap" style="margin-bottom:12px;">
      <button class="btn btn-sm btn-soft" id="btn-copy-unclaimed">📋 复制未认领 (${unclaimedNames.length})</button>
      <button class="btn btn-sm btn-pine-soft" id="btn-toggle-pairings">${state.showAdminPairings ? '🙈 隐藏配对' : '👁 临时查看配对'}</button>
      ${!av.revealed ? `
        <button class="btn btn-sm btn-soft" id="btn-admin-join">➕ 中途加人插环</button>
        <button class="btn btn-sm btn-soft" id="btn-admin-reshuffle">🔀 重新洗牌</button>
        <button class="btn btn-sm btn-terra" id="btn-admin-reveal">🎉 一键全员揭晓</button>
      ` : '<span class="badge badge-pine">本局已揭晓</span>'}
    </div>

    <div style="border:1px solid var(--border); border-radius:12px; padding:4px 12px; margin-bottom:12px;">
      ${av.members.map((m) => `
        <div class="admin-member-row">
          <div class="row-between">
            <div>
              <strong style="${m.status === 'dropped' ? 'text-decoration:line-through; color:#888;' : ''}">${escapeHtml(m.name)}</strong>
              ${m.verifyCode ? `<span class="badge badge-gray">尾号 ${escapeHtml(m.verifyCode)}</span>` : ''}
              <span class="badge ${m.status === 'dropped' ? 'badge-gray' : m.claimed ? 'badge-pine' : 'badge-amber'}">
                ${m.status === 'dropped' ? '已退出' : m.claimed ? '已认领' : '未认领'}
              </span>
              <span class="muted" style="font-size:12px;">愿望${m.wishCount} · ${m.guessSubmitted ? '已猜' : '未猜'}</span>
            </div>
            ${state.showAdminPairings && m.status === 'active' ? `
              <span class="badge badge-terra">守护→${escapeHtml(m.masterName)}</span>
            ` : ''}
          </div>
          ${!av.revealed && m.status === 'active' ? `
            <div class="row wrap">
              ${m.claimed ? `<button class="btn btn-sm btn-soft" data-reset-pin="${m.id}" data-name="${escapeHtml(m.name)}">重置口令</button>` : ''}
              <button class="btn btn-sm btn-danger-soft" data-drop-member="${m.id}" data-name="${escapeHtml(m.name)}">临时退出并自动补环</button>
            </div>
          ` : ''}
        </div>
      `).join('')}
    </div>

    ${av.repairLogs.length > 0 ? `
      <div style="margin-bottom:12px;">
        <strong style="font-size:13px;">补环 / 调整记录</strong>
        ${av.repairLogs.map((l) => `<div class="muted" style="font-size:12px; margin-top:4px;">• ${escapeHtml(l.summary)}</div>`).join('')}
      </div>
    ` : ''}

    <div class="row-between">
      <button class="btn btn-sm btn-outline" id="btn-admin-logout">退出领队权限</button>
      <button class="btn btn-sm btn-danger-soft" id="btn-admin-destroy">销毁本局（日抛）</button>
    </div>
  `);

  document.getElementById('modal-close').onclick = closeModal;

  document.getElementById('btn-copy-unclaimed').onclick = () => {
    if (unclaimedNames.length === 0) return showToast('全员都已认领啦！');
    copyText(`还没认领「天使与主人」任务的队友请点群链接认领：${unclaimedNames.join('、')}`, '未认领名单已复制');
  };

  document.getElementById('btn-toggle-pairings').onclick = () => {
    state.showAdminPairings = !state.showAdminPairings;
    renderAdminSheet();
  };

  document.getElementById('btn-admin-logout').onclick = () => {
    setStoredLeaderToken(state.roomId, '');
    state.showAdminPairings = false;
    closeModal();
  };

  const joinBtn = document.getElementById('btn-admin-join');
  if (joinBtn) {
    joinBtn.onclick = () => {
      openModal(`
        <div class="card-head">
          <h3 class="card-title">➕ 中途新加人插环</h3>
          <button class="btn btn-sm btn-soft" id="modal-close">返回</button>
        </div>
        <p class="muted">系统会优先把新队友插在尚未完成任务的天使后面，只改动这 1 个人的守护指向，其余队友进度不变。</p>
        <form id="form-admin-join">
          <div class="field">
            <label>新队员姓名</label>
            <input type="text" id="input-join-name" required autofocus />
          </div>
          <div class="field">
            <label>核验尾号（选填 4 位数字）</label>
            <input type="tel" id="input-join-verify" maxlength="4" placeholder="留空则直接自设口令认领" />
          </div>
          <button class="btn btn-primary btn-block" type="submit">确认插环加入</button>
        </form>
      `);
      document.getElementById('modal-close').onclick = refreshAdminModal;
      document.getElementById('form-admin-join').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const res = await api(`/api/rooms/${state.roomId}/admin/join`, {
            method: 'POST',
            leaderToken: state.leaderToken,
            body: {
              name: document.getElementById('input-join-name').value,
              verifyCode: document.getElementById('input-join-verify').value
            }
          });
          showToast(res.summary);
          await loadRoomData();
          await refreshAdminModal();
        } catch (err) {
          showToast(err.message);
        }
      };
    };
  }

  const reshuffleBtn = document.getElementById('btn-admin-reshuffle');
  if (reshuffleBtn) {
    reshuffleBtn.onclick = () => {
      openModal(`
        <div class="card-head">
          <h3 class="card-title">🔀 重新洗牌配对</h3>
          <button class="btn btn-sm btn-soft" id="modal-close">返回</button>
        </div>
        <p class="muted">重洗会重新分配当前所有在团成员的主人，建议仅在发车开局前、大家还没行动时使用。</p>
        <div class="mode-grid" style="margin-bottom:14px;">
          <button type="button" class="mode-option ${av.mode === 'single_cycle' ? 'active' : ''}" data-reshuffle-mode="single_cycle">
            <strong>单一大循环</strong>
            <span>100% 唯一大圆环</span>
          </button>
          <button type="button" class="mode-option ${av.mode === 'no_mutual' ? 'active' : ''}" data-reshuffle-mode="no_mutual">
            <strong>随机防互抽</strong>
            <span>子环≥3人，不互抽</span>
          </button>
        </div>
        <button class="btn btn-terra btn-block" id="btn-confirm-reshuffle">确认按所选模式重洗</button>
      `);
      let chosenMode = av.mode;
      modalRoot.querySelectorAll('[data-reshuffle-mode]').forEach((b) => {
        b.onclick = () => {
          modalRoot.querySelectorAll('[data-reshuffle-mode]').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          chosenMode = b.dataset.reshuffleMode;
        };
      });
      document.getElementById('modal-close').onclick = refreshAdminModal;
      document.getElementById('btn-confirm-reshuffle').onclick = async () => {
        try {
          await api(`/api/rooms/${state.roomId}/admin/reshuffle`, {
            method: 'POST',
            leaderToken: state.leaderToken,
            body: { mode: chosenMode }
          });
          showToast('已重新洗牌配对');
          await loadRoomData();
          await refreshAdminModal();
        } catch (err) {
          showToast(err.message);
        }
      };
    };
  }

  const revealBtn = document.getElementById('btn-admin-reveal');
  if (revealBtn) {
    revealBtn.onclick = async () => {
      if (!confirm('确定要现在「全员揭晓」吗？揭晓后所有成员都会看到完整守护链条！')) return;
      try {
        await api(`/api/rooms/${state.roomId}/admin/reveal`, {
          method: 'POST',
          leaderToken: state.leaderToken
        });
        closeModal();
        state.tab = 'reveal';
        showToast('🎉 全员揭晓成功！');
        await loadRoomData();
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  document.getElementById('btn-admin-destroy').onclick = async () => {
    if (!confirm('确认要销毁这个日抛房间吗？销毁后链接立即失效且不可恢复。')) return;
    try {
      await api(`/api/rooms/${state.roomId}`, {
        method: 'DELETE',
        leaderToken: state.leaderToken
      });
      setStoredLeaderToken(state.roomId, '');
      setStoredMemberToken(state.roomId, '');
      closeModal();
      window.history.pushState({}, '', '/');
      state.roomId = '';
      state.room = null;
      state.privateView = null;
      showToast('房间已销毁');
      render();
    } catch (err) {
      showToast(err.message);
    }
  };

  modalRoot.querySelectorAll('[data-reset-pin]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await api(`/api/rooms/${state.roomId}/admin/reset-pin`, {
          method: 'POST',
          leaderToken: state.leaderToken,
          body: { memberId: btn.dataset.resetPin }
        });
        showToast(res.summary);
        await loadRoomData();
        await refreshAdminModal();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  modalRoot.querySelectorAll('[data-drop-member]').forEach((btn) => {
    btn.onclick = async () => {
      const name = btn.dataset.name;
      if (!confirm(`确认「${name}」临时退出吗？系统会自动把 TA 的前任天使接到 TA 的下一位主人，其余队友完全不受影响。`)) return;
      try {
        const res = await api(`/api/rooms/${state.roomId}/admin/drop`, {
          method: 'POST',
          leaderToken: state.leaderToken,
          body: { memberId: btn.dataset.dropMember }
        });
        showToast(res.summary);
        await loadRoomData();
        await refreshAdminModal();
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

function render() {
  if (!state.roomId) renderLanding();
  else renderRoom();
}

window.addEventListener('popstate', () => {
  state.roomId = new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '';
  loadRoomData();
});

loadRoomData();
