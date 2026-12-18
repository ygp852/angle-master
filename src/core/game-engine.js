import crypto from 'node:crypto';

export const PRESET_WISHES = [
  '山顶请我喝一杯热奶茶或冰可乐',
  '在最美风景点帮我拍一张大片',
  '当众找个理由认真夸我三句不重样',
  '对着山谷学三声公鸡打鸣让我笑一下',
  '悄悄塞给我一颗糖或补充能量的小零食',
  '下山或休息时陪我合唱一段副歌',
  '帮我背半小时水或小物件减负',
  '用树叶或石头给我拼一个祝福小礼物'
];

export function randomId(bytes = 4) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function hashPin(pin, salt = 'angel-master-v1') {
  return crypto.createHash('sha256').update(`${salt}:${String(pin).trim()}`).digest('hex');
}

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Parse roster lines pasted from WeChat group relay.
 * Supports: "1. 张三", "2、李四 8821", "王五(1234)", "赵六-5678"
 */
export function parseRosterText(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('请填写团员名单');
  }
  const lines = rawText
    .split(/\r?\n|,|，|;|；/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed = [];
  const seen = new Set();

  for (const rawLine of lines) {
    // Strip leading numbering like "1. ", "12、", "3) ", "(4) "
    let cleaned = rawLine.replace(/^\s*(?:\(?\d{1,3}\)?[.)、\s:-]+)\s*/, '').trim();
    if (!cleaned) continue;

    let name = cleaned;
    let verifyCode = '';

    // Match trailing optional 4-digit verify code: "张三 8821" / "张三(8821)" / "张三-8821"
    const codeMatch = cleaned.match(/^(.+?)(?:[\s\-_/（(]+)(\d{4})[）)]?\s*$/);
    if (codeMatch) {
      name = codeMatch[1].trim();
      verifyCode = codeMatch[2];
    }

    if (!name) continue;
    if (seen.has(name)) {
      throw new Error(`名单里有重复名字「${name}」，请区分（如 ${name}A / ${name}B）`);
    }
    seen.add(name);
    parsed.push({ name, verifyCode });
  }

  if (parsed.length < 3) {
    throw new Error('至少需要 3 位团员才能组成不互抽闭环');
  }
  if (parsed.length > 80) {
    throw new Error('单局最多支持 80 人');
  }
  return parsed;
}

/**
 * Generate pairings map { angelId -> masterId }.
 * - single_cycle: 100% single Hamiltonian cycle (zero small loops)
 * - no_mutual: random derangement with all cycle lengths >= 3
 */
export function generatePairings(memberIds, mode = 'single_cycle') {
  const n = memberIds.length;
  if (n < 3) {
    throw new Error('至少需要 3 位在团成员才能生成配对');
  }

  if (mode === 'no_mutual' && n >= 4) {
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const target = shuffleArray(memberIds);
      let valid = true;
      const map = new Map();
      for (let i = 0; i < n; i += 1) {
        if (memberIds[i] === target[i]) {
          valid = false;
          break;
        }
        map.set(memberIds[i], target[i]);
      }
      if (!valid) continue;

      // Ensure no 2-cycles (mutual draws)
      for (let i = 0; i < n; i += 1) {
        const a = memberIds[i];
        const b = map.get(a);
        if (map.get(b) === a) {
          valid = false;
          break;
        }
      }
      if (valid) {
        return Object.fromEntries(map);
      }
    }
  }

  // Default / fallback: single Hamiltonian cycle
  const ring = shuffleArray(memberIds);
  const result = {};
  for (let i = 0; i < ring.length; i += 1) {
    result[ring[i]] = ring[(i + 1) % ring.length];
  }
  return result;
}

/**
 * Create a fresh disposable hiking trip room.
 */
export function createRoomState({ title, leaderPin, rosterText, mode = 'single_cycle' }) {
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) {
    throw new Error('请填写本次徒步路线名称');
  }
  const cleanLeaderPin = String(leaderPin || '').trim();
  if (!/^\d{4,8}$/.test(cleanLeaderPin)) {
    throw new Error('领队管理口令请设为 4–8 位数字');
  }
  const validMode = mode === 'no_mutual' ? 'no_mutual' : 'single_cycle';
  const roster = parseRosterText(rosterText);

  const members = roster.map((entry) => ({
    id: `m_${randomId(4)}`,
    name: entry.name,
    verifyCode: entry.verifyCode || '',
    status: 'active', // 'active' | 'dropped'
    pinHash: null,
    sessionToken: null,
    masterId: null,
    reassignedNotice: '',
    completedWishIds: [],
    guessAngelId: null,
    guessReason: '',
    guessUpdatedAt: null
  }));

  const pairings = generatePairings(
    members.map((m) => m.id),
    validMode
  );
  for (const m of members) {
    m.masterId = pairings[m.id];
  }

  const now = new Date().toISOString();
  return {
    id: generateRoomCode(),
    title: cleanTitle,
    mode: validMode,
    leaderPinHash: hashPin(cleanLeaderPin),
    leaderToken: randomId(12),
    createdAt: now,
    updatedAt: now,
    revealed: false,
    revealedAt: null,
    archived: false,
    members,
    wishes: [], // { id, ownerId, text, createdAt, updatedAt, assistCount, assistedByTokens:[], comments:[{id, alias, text, createdAt}] }
    secretNotes: [], // { id, fromAngelId, toMasterId, text, createdAt }
    repairLogs: [] // { id, type, summary, affectedAngelName, createdAt }
  };
}

export function getActiveMembers(room) {
  return room.members.filter((m) => m.status === 'active');
}

export function findMember(room, memberId) {
  return room.members.find((m) => m.id === memberId) || null;
}

/**
 * Compute cycle diagnostics for verification and reveal visualization.
 */
export function inspectCycles(room) {
  const active = getActiveMembers(room);
  const byId = new Map(active.map((m) => [m.id, m]));
  const visited = new Set();
  const cycles = [];

  for (const m of active) {
    if (visited.has(m.id)) continue;
    const chain = [];
    let cur = m;
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      chain.push(cur.id);
      cur = byId.get(cur.masterId);
    }
    cycles.push(chain);
  }

  const hasSelfLoop = active.some((m) => m.masterId === m.id);
  const hasMutualDraw = active.some((m) => {
    const target = byId.get(m.masterId);
    return target && target.masterId === m.id;
  });
  const hasBrokenLink = active.some((m) => !m.masterId || !byId.has(m.masterId));

  return {
    activeCount: active.length,
    cycleCount: cycles.length,
    cycles,
    hasSelfLoop,
    hasMutualDraw,
    hasBrokenLink
  };
}

/**
 * O(1) dropout bridge repair:
 * B -> C -> D becomes B -> D.
 * If C was in a 3-cycle and bridging creates a 2-cycle (A <-> B),
 * automatically splice it into an adjacent cycle so cycle length stays >= 3.
 */
export function repairOnMemberDrop(room, memberId) {
  if (room.revealed) {
    throw new Error('活动已揭晓，无法再调整配对');
  }
  const target = findMember(room, memberId);
  if (!target) throw new Error('未找到该团员');
  if (target.status === 'dropped') throw new Error(`「${target.name}」已经是退出状态`);

  const activeBefore = getActiveMembers(room);
  if (activeBefore.length <= 3) {
    throw new Error('当前在团仅剩 3 人，退出后不足 3 人无法维持不互抽闭环，建议直接进入揭晓');
  }

  const angel = room.members.find((m) => m.status === 'active' && m.masterId === target.id);
  const nextMaster = findMember(room, target.masterId);
  if (!angel || !nextMaster || nextMaster.status !== 'active') {
    throw new Error('当前配对链异常，请联系刷新或重新洗牌');
  }

  target.status = 'dropped';
  target.masterId = null;

  const affectedAngels = [];

  if (angel.id === nextMaster.id) {
    throw new Error('检测到两人互抽异常，请重新洗牌');
  }

  angel.masterId = nextMaster.id;
  angel.reassignedNotice = `原守护对象「${target.name}」已临时退出，系统已为你自动接上新主人「${nextMaster.name}」`;
  affectedAngels.push(angel.name);

  // Guard against 3-cycle degrading into a 2-cycle (mutual draw) when mode is no_mutual
  if (nextMaster.masterId === angel.id) {
    const remaining = getActiveMembers(room);
    const other = remaining.find((m) => m.id !== angel.id && m.id !== nextMaster.id);
    if (other) {
      const otherAngel = remaining.find((m) => m.masterId === other.id);
      if (otherAngel && otherAngel.id !== angel.id && otherAngel.id !== nextMaster.id) {
        otherAngel.masterId = angel.id;
        nextMaster.masterId = other.id;
        otherAngel.reassignedNotice = `因队伍调整防互抽合并，你的新主人已更新为「${angel.name}」`;
        nextMaster.reassignedNotice = `因队伍调整防互抽合并，你的新主人已更新为「${other.name}」`;
        affectedAngels.push(otherAngel.name, nextMaster.name);
      }
    }
  }

  // Clear guesses pointing to the dropped member so guessers can pick again
  for (const m of room.members) {
    if (m.guessAngelId === target.id) {
      m.guessAngelId = null;
      m.guessReason = '';
    }
  }

  const summary = `「${target.name}」临时退出，已自动无缝补环（仅调整了 ${affectedAngels.join('、')} 的守护指向，其余团员完全不受影响）`;
  room.repairLogs.unshift({
    id: `log_${randomId(4)}`,
    type: 'drop',
    summary,
    affectedAngelNames: affectedAngels,
    createdAt: new Date().toISOString()
  });
  room.updatedAt = new Date().toISOString();
  return { summary, affectedAngels };
}

/**
 * Late join splice: insert X between B -> C so B -> X -> C.
 * Prefers an angel B who has not completed any wish yet (or has not claimed yet).
 */
export function spliceNewMember(room, { name, verifyCode = '' }) {
  if (room.revealed) {
    throw new Error('活动已揭晓，无法再加入新成员');
  }
  const cleanName = (name || '').trim();
  if (!cleanName) throw new Error('请输入新团员姓名');
  if (room.members.some((m) => m.name === cleanName && m.status === 'active')) {
    throw new Error(`团里已有「${cleanName}」，请换个区分名字`);
  }
  const cleanCode = String(verifyCode || '').trim();
  if (cleanCode && !/^\d{4}$/.test(cleanCode)) {
    throw new Error('核验尾号请留空或填写 4 位数字');
  }

  const active = getActiveMembers(room);
  if (active.length < 3) {
    throw new Error('当前在团人数不足 3 人，无法插环');
  }

  // Prefer unclaimed angel, then angel with 0 completed wishes, then any active angel
  const candidateAngel =
    active.find((m) => !m.pinHash) ||
    active.find((m) => m.completedWishIds.length === 0) ||
    active[0];

  const oldMaster = findMember(room, candidateAngel.masterId);
  const newMember = {
    id: `m_${randomId(4)}`,
    name: cleanName,
    verifyCode: cleanCode,
    status: 'active',
    pinHash: null,
    sessionToken: null,
    masterId: oldMaster.id,
    reassignedNotice: '',
    completedWishIds: [],
    guessAngelId: null,
    guessReason: '',
    guessUpdatedAt: null
  };

  candidateAngel.masterId = newMember.id;
  candidateAngel.reassignedNotice = `有新队友「${cleanName}」中途加入，你的守护对象已更新为「${cleanName}」`;

  room.members.push(newMember);
  const summary = `新团员「${cleanName}」已插环加入（仅「${candidateAngel.name}」的守护对象更新为「${cleanName}」，由「${cleanName}」接手守护「${oldMaster.name}」）`;
  room.repairLogs.unshift({
    id: `log_${randomId(4)}`,
    type: 'join',
    summary,
    affectedAngelNames: [candidateAngel.name],
    createdAt: new Date().toISOString()
  });
  room.updatedAt = new Date().toISOString();
  return { member: newMember, summary };
}

/**
 * STRICT NEED-TO-KNOW PROJECTION:
 * Public room payload BEFORE reveal MUST NEVER contain masterId or angelId.
 */
export function getPublicRoomView(room) {
  const wishCountByMember = new Map();
  for (const w of room.wishes) {
    wishCountByMember.set(w.ownerId, (wishCountByMember.get(w.ownerId) || 0) + 1);
  }

  const activeMembers = getActiveMembers(room);
  const publicMembers = room.members.map((m) => ({
    id: m.id,
    name: m.name,
    status: m.status,
    claimed: Boolean(m.pinHash),
    hasVerifyCode: Boolean(m.verifyCode),
    wishCount: wishCountByMember.get(m.id) || 0,
    guessSubmitted: Boolean(m.guessAngelId)
  }));

  // Public wishes ONLY attach wisher's name, NEVER who their angel/master is
  const memberById = new Map(room.members.map((m) => [m.id, m]));
  const publicWishes = room.wishes
    .filter((w) => memberById.get(w.ownerId)?.status === 'active')
    .map((w) => ({
      id: w.id,
      ownerId: w.ownerId,
      ownerName: memberById.get(w.ownerId)?.name || '未知',
      text: w.text,
      assistCount: w.assistCount || 0,
      comments: (w.comments || []).map((c) => ({
        id: c.id,
        alias: c.alias,
        text: c.text,
        createdAt: c.createdAt
      })),
      createdAt: w.createdAt
    }));

  const base = {
    id: room.id,
    title: room.title,
    mode: room.mode,
    createdAt: room.createdAt,
    revealed: room.revealed,
    revealedAt: room.revealedAt,
    archived: room.archived,
    stats: {
      activeCount: activeMembers.length,
      droppedCount: room.members.length - activeMembers.length,
      claimedCount: activeMembers.filter((m) => Boolean(m.pinHash)).length,
      wishedMemberCount: activeMembers.filter((m) => (wishCountByMember.get(m.id) || 0) > 0).length,
      guessCount: activeMembers.filter((m) => Boolean(m.guessAngelId)).length,
      totalWishes: publicWishes.length
    },
    members: publicMembers,
    wishes: publicWishes,
    presetWishes: PRESET_WISHES
  };

  if (room.revealed) {
    base.revealData = buildRevealData(room);
  }
  return base;
}

/**
 * Private projection for an authenticated member.
 * Returns ONLY their own master, their own received anonymous notes, their own wishes, and their own guess.
 */
export function getMemberPrivateView(room, member) {
  const master = findMember(room, member.masterId);
  const masterWishes = master
    ? room.wishes
        .filter((w) => w.ownerId === master.id)
        .map((w) => ({
          id: w.id,
          text: w.text,
          completedByMe: member.completedWishIds.includes(w.id),
          assistCount: w.assistCount || 0
        }))
    : [];

  const myWishes = room.wishes
    .filter((w) => w.ownerId === member.id)
    .map((w) => ({
      id: w.id,
      text: w.text,
      assistCount: w.assistCount || 0,
      comments: w.comments || []
    }));

  const receivedNotes = room.secretNotes
    .filter((n) => n.toMasterId === member.id)
    .map((n) => ({
      id: n.id,
      text: n.text,
      createdAt: n.createdAt
    }));

  const sentNotes = room.secretNotes
    .filter((n) => n.fromAngelId === member.id && n.toMasterId === member.masterId)
    .map((n) => ({
      id: n.id,
      text: n.text,
      createdAt: n.createdAt
    }));

  return {
    me: {
      id: member.id,
      name: member.name,
      status: member.status,
      reassignedNotice: member.reassignedNotice || ''
    },
    master: master
      ? {
          id: master.id,
          name: master.name,
          wishes: masterWishes
        }
      : null,
    myWishes,
    receivedNotes,
    sentNotes,
    myGuess: {
      guessAngelId: member.guessAngelId,
      guessAngelName: member.guessAngelId ? findMember(room, member.guessAngelId)?.name || '' : '',
      guessReason: member.guessReason || ''
    }
  };
}

export function buildRevealData(room) {
  const active = getActiveMembers(room);
  const byId = new Map(active.map((m) => [m.id, m]));
  const angelOf = new Map();
  for (const m of active) {
    if (m.masterId) angelOf.set(m.masterId, m);
  }

  const { cycles } = inspectCycles(room);
  const chainViews = cycles.map((chainIds) =>
    chainIds.map((id) => {
      const m = byId.get(id);
      const myAngel = angelOf.get(id);
      const myMaster = byId.get(m.masterId);
      const guessedCorrectly = Boolean(myAngel && m.guessAngelId === myAngel.id);
      return {
        id: m.id,
        name: m.name,
        angelName: myAngel ? myAngel.name : '暂无',
        masterName: myMaster ? myMaster.name : '暂无',
        guessName: m.guessAngelId ? findMember(room, m.guessAngelId)?.name || '未猜' : '未猜',
        guessReason: m.guessReason || '',
        guessedCorrectly,
        completedCount: m.completedWishIds.length
      };
    })
  );

  // Fun awards
  const detectives = chainViews.flat().filter((p) => p.guessedCorrectly).map((p) => p.name);
  const topWishes = [...room.wishes]
    .filter((w) => byId.has(w.ownerId))
    .sort((a, b) => (b.assistCount || 0) - (a.assistCount || 0))
    .slice(0, 3)
    .map((w) => ({
      ownerName: byId.get(w.ownerId)?.name || '',
      text: w.text,
      assistCount: w.assistCount || 0
    }));

  const diligentAngels = [...active]
    .sort((a, b) => b.completedWishIds.length - a.completedWishIds.length)
    .filter((m) => m.completedWishIds.length > 0)
    .slice(0, 3)
    .map((m) => ({ name: m.name, completedCount: m.completedWishIds.length }));

  return {
    cycles: chainViews,
    droppedNames: room.members.filter((m) => m.status === 'dropped').map((m) => m.name),
    repairLogs: room.repairLogs,
    awards: {
      detectives,
      topWishes,
      diligentAngels
    }
  };
}
