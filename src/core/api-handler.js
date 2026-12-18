import {
  createRoomState,
  findMember,
  generatePairings,
  getActiveMembers,
  getMemberPrivateView,
  getPublicRoomView,
  hashPin,
  inspectCycles,
  randomId,
  repairOnMemberDrop,
  spliceNewMember
} from './game-engine.js';

function ok(body, status = 200) {
  return { status, body };
}

function fail(message, status = 400) {
  return { status, body: { error: message } };
}

async function requireRoom(store, roomId) {
  const room = await store.get(roomId);
  if (!room) return null;
  return room;
}

function authMember(room, token) {
  if (!token) return null;
  return room.members.find((m) => m.sessionToken === token && m.status === 'active') || null;
}

function authLeader(room, token) {
  if (!token) return false;
  return room.leaderToken === token;
}

const ANON_ALIASES = [
  '热心山友',
  '路过吃瓜队员',
  '神秘递水侠',
  '山顶起哄官',
  '拐杖小助手',
  '背影摄影师'
];

export async function handleApiRequest({ method, pathname, headers, body }, store) {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  // 1. Create room
  if (method === 'POST' && cleanPath === '/api/rooms') {
    try {
      const room = createRoomState(body || {});
      await store.save(room);
      return ok({
        roomId: room.id,
        leaderToken: room.leaderToken,
        room: getPublicRoomView(room)
      }, 201);
    } catch (err) {
      return fail(err.message);
    }
  }

  // Match /api/rooms/:roomId...
  const match = cleanPath.match(/^\/api\/rooms\/([A-Za-z0-9]+)(\/.*)?$/);
  if (!match) {
    return fail('接口不存在', 404);
  }

  const roomId = match[1].toUpperCase();
  const subPath = match[2] || '';
  const room = await requireRoom(store, roomId);
  if (!room) {
    return fail('未找到该徒步局，请核对链接或房间码是否已作废', 404);
  }

  const memberToken = headers['x-member-token'] || '';
  const leaderToken = headers['x-leader-token'] || '';

  // 2. Public room summary
  if (method === 'GET' && subPath === '') {
    return ok({ room: getPublicRoomView(room) });
  }

  // 3. Destroy room (leader)
  if (method === 'DELETE' && subPath === '') {
    if (!authLeader(room, leaderToken)) return fail('需要领队管理权限', 401);
    await store.delete(room.id);
    return ok({ deleted: true });
  }

  // 4. Claim / verify member identity
  if (method === 'POST' && subPath === '/claim') {
    const { memberId, pin, verifyCode } = body || {};
    const member = findMember(room, memberId);
    if (!member) return fail('未找到该成员', 404);
    if (member.status === 'dropped') return fail('你已被标记退出本场活动', 403);

    const cleanPin = String(pin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return fail('请输入 4 位数字口令');
    }

    if (!member.pinHash) {
      if (member.verifyCode && String(verifyCode || '').trim() !== member.verifyCode) {
        return fail('核验尾号不正确，请确认你是本人或联系领队');
      }
      member.pinHash = hashPin(cleanPin);
      member.sessionToken = `mem_${randomId(12)}`;
      room.updatedAt = new Date().toISOString();
      await store.save(room);
    } else {
      if (hashPin(cleanPin) !== member.pinHash) {
        return fail('口令不对哦，如忘记请联系领队一键重置', 401);
      }
      if (!member.sessionToken) {
        member.sessionToken = `mem_${randomId(12)}`;
        await store.save(room);
      }
    }

    return ok({
      memberToken: member.sessionToken,
      privateView: getMemberPrivateView(room, member)
    });
  }

  // 5. Public wish plaza interactions (assist & decoy comment)
  const wishAssistMatch = subPath.match(/^\/wishes\/([^/]+)\/assist$/);
  if (method === 'POST' && wishAssistMatch) {
    if (room.revealed) return fail('活动已揭晓，广场互动已定格');
    const wish = room.wishes.find((w) => w.id === wishAssistMatch[1]);
    if (!wish) return fail('愿望不存在', 404);
    const clientKey = String((body && body.clientKey) || memberToken || 'guest').slice(0, 48);
    wish.assistedBy = wish.assistedBy || [];
    const idx = wish.assistedBy.indexOf(clientKey);
    let assisted = false;
    if (idx >= 0) {
      wish.assistedBy.splice(idx, 1);
    } else {
      wish.assistedBy.push(clientKey);
      assisted = true;
    }
    wish.assistCount = wish.assistedBy.length;
    await store.save(room);
    return ok({ assistCount: wish.assistCount, assisted });
  }

  const wishCommentMatch = subPath.match(/^\/wishes\/([^/]+)\/comments$/);
  if (method === 'POST' && wishCommentMatch) {
    if (room.revealed) return fail('活动已揭晓，广场互动已定格');
    const wish = room.wishes.find((w) => w.id === wishCommentMatch[1]);
    if (!wish) return fail('愿望不存在', 404);
    const text = String((body && body.text) || '').trim();
    if (!text) return fail('请先写一句吐槽或助攻的话');
    if (text.length > 80) return fail('留言最多 80 字');

    const rawAlias = String((body && body.alias) || '').trim().slice(0, 16);
    const alias = rawAlias || ANON_ALIASES[Math.floor(Math.random() * ANON_ALIASES.length)];
    wish.comments = wish.comments || [];
    if (wish.comments.length >= 40) return fail('这条愿望评论已经够热闹啦');
    const comment = {
      id: `c_${randomId(4)}`,
      alias,
      text,
      createdAt: new Date().toISOString()
    };
    wish.comments.push(comment);
    await store.save(room);
    return ok({ comment }, 201);
  }

  // 6. Member-authenticated routes (/me...)
  if (subPath === '/me' || subPath.startsWith('/me/')) {
    const member = authMember(room, memberToken);
    if (!member) return fail('请先选名字并输入 4 位口令认领身份', 401);

    if (method === 'GET' && subPath === '/me') {
      return ok({ privateView: getMemberPrivateView(room, member) });
    }

    if (method === 'POST' && subPath === '/me/notice-ack') {
      member.reassignedNotice = '';
      await store.save(room);
      return ok({ privateView: getMemberPrivateView(room, member) });
    }

    if (method === 'POST' && subPath === '/me/wishes') {
      if (room.revealed) return fail('活动已揭晓，不能再修改愿望啦');
      const text = String((body && body.text) || '').trim();
      if (!text) return fail('愿望内容不能为空');
      if (text.length > 60) return fail('单条愿望请控制在 60 字以内');
      const existing = room.wishes.filter((w) => w.ownerId === member.id);
      if (existing.length >= 3) return fail('每人最多许 3 个愿望哦');

      const now = new Date().toISOString();
      const wish = {
        id: `w_${randomId(4)}`,
        ownerId: member.id,
        text,
        assistCount: 0,
        assistedBy: [],
        comments: [],
        createdAt: now,
        updatedAt: now
      };
      room.wishes.push(wish);
      room.updatedAt = now;
      await store.save(room);
      return ok({ wish, privateView: getMemberPrivateView(room, member) }, 201);
    }

    const myWishMatch = subPath.match(/^\/me\/wishes\/([^/]+)$/);
    if (myWishMatch) {
      if (room.revealed) return fail('活动已揭晓，不能再修改愿望啦');
      const idx = room.wishes.findIndex((w) => w.id === myWishMatch[1] && w.ownerId === member.id);
      if (idx < 0) return fail('未找到该愿望', 404);

      if (method === 'PUT') {
        const text = String((body && body.text) || '').trim();
        if (!text) return fail('愿望内容不能为空');
        if (text.length > 60) return fail('单条愿望请控制在 60 字以内');
        room.wishes[idx].text = text;
        room.wishes[idx].updatedAt = new Date().toISOString();
        await store.save(room);
        return ok({ privateView: getMemberPrivateView(room, member) });
      }
      if (method === 'DELETE') {
        room.wishes.splice(idx, 1);
        await store.save(room);
        return ok({ privateView: getMemberPrivateView(room, member) });
      }
    }

    const toggleMasterWishMatch = subPath.match(/^\/me\/master-wishes\/([^/]+)\/toggle$/);
    if (method === 'POST' && toggleMasterWishMatch) {
      const wishId = toggleMasterWishMatch[1];
      const masterWish = room.wishes.find((w) => w.id === wishId && w.ownerId === member.masterId);
      if (!masterWish) return fail('未找到主人的这条愿望', 404);
      const pos = member.completedWishIds.indexOf(wishId);
      if (pos >= 0) {
        member.completedWishIds.splice(pos, 1);
      } else {
        member.completedWishIds.push(wishId);
      }
      await store.save(room);
      return ok({ privateView: getMemberPrivateView(room, member) });
    }

    if (method === 'POST' && subPath === '/me/notes') {
      if (room.revealed) return fail('活动已揭晓，不用再发匿名小纸条啦');
      const text = String((body && body.text) || '').trim();
      if (!text) return fail('小纸条内容不能为空');
      if (text.length > 80) return fail('小纸条最多 80 字');
      if (!member.masterId) return fail('当前暂无对应主人');

      room.secretNotes.push({
        id: `n_${randomId(4)}`,
        fromAngelId: member.id,
        toMasterId: member.masterId,
        text,
        createdAt: new Date().toISOString()
      });
      await store.save(room);
      return ok({ privateView: getMemberPrivateView(room, member) }, 201);
    }

    if (method === 'POST' && subPath === '/me/guess') {
      if (room.revealed) return fail('活动已揭晓，不能再改猜测啦');
      const { guessAngelId, guessReason } = body || {};
      const guessed = findMember(room, guessAngelId);
      if (!guessed || guessed.status !== 'active') return fail('请选择一位在团成员');
      if (guessed.id === member.id) return fail('天使不会是自己哦');

      member.guessAngelId = guessed.id;
      member.guessReason = String(guessReason || '').trim().slice(0, 80);
      member.guessUpdatedAt = new Date().toISOString();
      await store.save(room);
      return ok({ privateView: getMemberPrivateView(room, member) });
    }

    return fail('未知个人操作', 404);
  }

  // 7. Leader admin login & management
  if (method === 'POST' && subPath === '/admin/login') {
    const pin = String((body && body.leaderPin) || '').trim();
    if (hashPin(pin) !== room.leaderPinHash) {
      return fail('领队口令不正确', 401);
    }
    return ok({ leaderToken: room.leaderToken });
  }

  if (subPath === '/admin' || subPath.startsWith('/admin/')) {
    if (!authLeader(room, leaderToken)) {
      return fail('需要领队管理权限', 401);
    }

    if (method === 'GET' && subPath === '/admin') {
      const byId = new Map(room.members.map((m) => [m.id, m]));
      const wishCountByMember = new Map();
      for (const w of room.wishes) {
        wishCountByMember.set(w.ownerId, (wishCountByMember.get(w.ownerId) || 0) + 1);
      }
      return ok({
        adminView: {
          roomId: room.id,
          title: room.title,
          mode: room.mode,
          revealed: room.revealed,
          cyclesInfo: inspectCycles(room),
          repairLogs: room.repairLogs,
          members: room.members.map((m) => ({
            id: m.id,
            name: m.name,
            verifyCode: m.verifyCode,
            status: m.status,
            claimed: Boolean(m.pinHash),
            wishCount: wishCountByMember.get(m.id) || 0,
            guessSubmitted: Boolean(m.guessAngelId),
            masterName: m.masterId ? byId.get(m.masterId)?.name || '' : '',
            completedCount: m.completedWishIds.length
          }))
        }
      });
    }

    if (method === 'POST' && subPath === '/admin/drop') {
      try {
        const result = repairOnMemberDrop(room, body && body.memberId);
        await store.save(room);
        return ok({ ...result, room: getPublicRoomView(room) });
      } catch (err) {
        return fail(err.message);
      }
    }

    if (method === 'POST' && subPath === '/admin/join') {
      try {
        const result = spliceNewMember(room, body || {});
        await store.save(room);
        return ok({ summary: result.summary, memberName: result.member.name, room: getPublicRoomView(room) }, 201);
      } catch (err) {
        return fail(err.message);
      }
    }

    if (method === 'POST' && subPath === '/admin/reset-pin') {
      const member = findMember(room, body && body.memberId);
      if (!member) return fail('未找到成员', 404);
      member.pinHash = null;
      member.sessionToken = null;
      await store.save(room);
      return ok({ summary: `已重置「${member.name}」的认领口令，TA 现在可以重新点名字认领` });
    }

    if (method === 'POST' && subPath === '/admin/reshuffle') {
      if (room.revealed) return fail('已揭晓的活动不能再重新洗牌');
      const nextMode = body && body.mode === 'no_mutual' ? 'no_mutual' : 'single_cycle';
      const active = getActiveMembers(room);
      if (active.length < 3) return fail('在团人数不足 3 人，无法洗牌');
      const pairings = generatePairings(active.map((m) => m.id), nextMode);
      room.mode = nextMode;
      for (const m of active) {
        m.masterId = pairings[m.id];
        m.completedWishIds = [];
        m.reassignedNotice = '领队重新洗牌了配对，请查看你的新主人';
      }
      room.repairLogs.unshift({
        id: `log_${randomId(4)}`,
        type: 'reshuffle',
        summary: `领队切换为「${nextMode === 'single_cycle' ? '单一大循环' : '随机防互抽'}」并重新洗牌配对`,
        affectedAngelNames: active.map((m) => m.name),
        createdAt: new Date().toISOString()
      });
      await store.save(room);
      return ok({ summary: '已重新洗牌配对' });
    }

    if (method === 'POST' && subPath === '/admin/reveal') {
      room.revealed = true;
      room.revealedAt = new Date().toISOString();
      await store.save(room);
      return ok({ room: getPublicRoomView(room) });
    }

    return fail('未知领队操作', 404);
  }

  return fail('接口不存在', 404);
}
