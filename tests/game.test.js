import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createRoomState,
  getPublicRoomView,
  inspectCycles,
  parseRosterText,
  repairOnMemberDrop,
  spliceNewMember
} from '../src/core/game-engine.js';
import { createAppServer } from '../src/server.js';
import { onRequest as edgeOnRequest } from '../edge-functions/api/[[default]].js';

function make25Roster() {
  return Array.from({ length: 25 }, (_, i) => `${i + 1}. 山友${i + 1} ${1001 + i}`).join('\n');
}

test('parseRosterText cleans numbering and extracts optional 4-digit verifyCode', () => {
  const parsed = parseRosterText('1. 张三 8821\n2、李四(1234)\n3) 王五\n赵六-5678');
  assert.deepEqual(parsed, [
    { name: '张三', verifyCode: '8821' },
    { name: '李四', verifyCode: '1234' },
    { name: '王五', verifyCode: '' },
    { name: '赵六', verifyCode: '5678' }
  ]);
  assert.throws(() => parseRosterText('张三\n张三'), /重复名字/);
  assert.throws(() => parseRosterText('张三\n李四'), /至少需要 3 位/);
});

test('single_cycle creates 100% single Hamiltonian cycle for 25 members with zero self/mutual loops', () => {
  for (let run = 0; run < 20; run += 1) {
    const room = createRoomState({
      title: '莫干山25人线',
      leaderPin: '8888',
      rosterText: make25Roster(),
      mode: 'single_cycle'
    });
    const diag = inspectCycles(room);
    assert.equal(diag.activeCount, 25);
    assert.equal(diag.cycleCount, 1);
    assert.equal(diag.hasSelfLoop, false);
    assert.equal(diag.hasMutualDraw, false);
    assert.equal(diag.hasBrokenLink, false);
  }
});

test('no_mutual mode prevents self loops and 2-cycles across repeated runs', () => {
  for (let run = 0; run < 20; run += 1) {
    const room = createRoomState({
      title: '武功山线',
      leaderPin: '6666',
      rosterText: make25Roster(),
      mode: 'no_mutual'
    });
    const diag = inspectCycles(room);
    assert.equal(diag.activeCount, 25);
    assert.equal(diag.hasSelfLoop, false);
    assert.equal(diag.hasMutualDraw, false);
    assert.equal(diag.hasBrokenLink, false);
    for (const c of diag.cycles) {
      assert.ok(c.length >= 3, `cycle length should be >= 3, got ${c.length}`);
    }
  }
});

test('O(1) dropout bridge repair preserves all unaffected pairings even on consecutive drops', () => {
  const room = createRoomState({
    title: '徽杭古道',
    leaderPin: '8888',
    rosterText: make25Roster(),
    mode: 'single_cycle'
  });

  const beforeMap = new Map(room.members.map((m) => [m.id, m.masterId]));
  const drop1 = room.members[5];
  const angelOfDrop1 = room.members.find((m) => m.masterId === drop1.id);
  const masterOfDrop1 = room.members.find((m) => m.id === drop1.masterId);

  const res1 = repairOnMemberDrop(room, drop1.id);
  assert.deepEqual(res1.affectedAngels, [angelOfDrop1.name]);
  assert.equal(angelOfDrop1.masterId, masterOfDrop1.id);
  assert.ok(angelOfDrop1.reassignedNotice.includes(masterOfDrop1.name));

  // Verify all other 23 active members kept the exact same master
  for (const m of room.members) {
    if (m.id === drop1.id || m.id === angelOfDrop1.id) continue;
    assert.equal(m.masterId, beforeMap.get(m.id));
  }

  // Drop the very next person in chain (consecutive drop)
  repairOnMemberDrop(room, masterOfDrop1.id);
  const diag = inspectCycles(room);
  assert.equal(diag.activeCount, 23);
  assert.equal(diag.cycleCount, 1);
  assert.equal(diag.hasSelfLoop, false);
  assert.equal(diag.hasMutualDraw, false);
  assert.equal(diag.hasBrokenLink, false);
});

test('3-cycle in no_mutual mode automatically merges into adjacent cycle when 1 member drops', () => {
  const room = createRoomState({
    title: '防互抽补环测试',
    leaderPin: '8888',
    rosterText: 'A\nB\nC\nD\nE\nF',
    mode: 'no_mutual'
  });
  // Force two 3-cycles: A->B->C->A and D->E->F->D
  const [A, B, C, D, E, F] = room.members;
  A.masterId = B.id; B.masterId = C.id; C.masterId = A.id;
  D.masterId = E.id; E.masterId = F.id; F.masterId = D.id;

  repairOnMemberDrop(room, C.id);
  const diag = inspectCycles(room);
  assert.equal(diag.activeCount, 5);
  assert.equal(diag.hasMutualDraw, false);
  assert.equal(diag.hasSelfLoop, false);
  assert.equal(diag.hasBrokenLink, false);
  assert.equal(diag.cycleCount, 1);
});

test('spliceNewMember inserts late joiner smoothly affecting only 1 angel', () => {
  const room = createRoomState({
    title: '插环测试',
    leaderPin: '8888',
    rosterText: '甲\n乙\n丙\n丁\n戊',
    mode: 'single_cycle'
  });
  const before = new Map(room.members.map((m) => [m.id, m.masterId]));
  const { member: newcomer } = spliceNewMember(room, { name: '临时小赵', verifyCode: '9999' });

  const changedCount = room.members.filter(
    (m) => m.id !== newcomer.id && m.masterId !== before.get(m.id)
  ).length;
  assert.equal(changedCount, 1);

  const diag = inspectCycles(room);
  assert.equal(diag.activeCount, 6);
  assert.equal(diag.cycleCount, 1);
  assert.equal(diag.hasBrokenLink, false);
});

test('strict secrecy: public room view before reveal NEVER exposes pairings or secrets', () => {
  const room = createRoomState({
    title: '保密测试线',
    leaderPin: '8888',
    rosterText: '林风\n苏晴\n陈默\n周小满',
    mode: 'single_cycle'
  });
  const pub = getPublicRoomView(room);
  const serialized = JSON.stringify(pub);
  assert.equal(pub.revealData, undefined);
  assert.equal(serialized.includes('masterId'), false);
  assert.equal(serialized.includes('pinHash'), false);
  assert.equal(serialized.includes('leaderToken'), false);
  assert.equal(serialized.includes('sessionToken'), false);
  assert.equal(serialized.includes('verifyCode'), false);
});

test('end-to-end HTTP flow: create -> claim -> wish -> plaza decoy -> drop repair -> guess -> reveal -> destroy', async () => {
  const tmpFile = path.join(os.tmpdir(), `angel-master-test-${Date.now()}.json`);
  const { server } = createAppServer(tmpFile);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function req(url, options = {}) {
    const res = await fetch(`${baseUrl}${url}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  try {
    // 1. Create room
    const created = await req('/api/rooms', {
      method: 'POST',
      body: {
        title: '周末徒步实测线',
        leaderPin: '2026',
        rosterText: '1. 林风 1001\n2. 苏晴 1002\n3. 陈默 1003\n4. 周小满 1004\n5. 阿哲 1005',
        mode: 'single_cycle'
      }
    });
    assert.equal(created.status, 201);
    const { roomId, leaderToken, room } = created.data;
    assert.equal(room.members.length, 5);

    const linfeng = room.members.find((m) => m.name === '林风');
    const suqing = room.members.find((m) => m.name === '苏晴');

    // 2. Claim with wrong verify code rejected
    const badClaim = await req(`/api/rooms/${roomId}/claim`, {
      method: 'POST',
      body: { memberId: linfeng.id, pin: '1234', verifyCode: '9999' }
    });
    assert.equal(badClaim.status, 400);

    // 3. Claim properly
    const claimLin = await req(`/api/rooms/${roomId}/claim`, {
      method: 'POST',
      body: { memberId: linfeng.id, pin: '1234', verifyCode: '1001' }
    });
    assert.equal(claimLin.status, 200);
    const linToken = claimLin.data.memberToken;
    assert.ok(claimLin.data.privateView.master.name);
    assert.notEqual(claimLin.data.privateView.master.name, '林风');

    const claimSu = await req(`/api/rooms/${roomId}/claim`, {
      method: 'POST',
      body: { memberId: suqing.id, pin: '4321', verifyCode: '1002' }
    });
    assert.equal(claimSu.status, 200);
    const suToken = claimSu.data.memberToken;

    // 4. Add wishes (max 3 enforced)
    for (let i = 1; i <= 3; i += 1) {
      const wRes = await req(`/api/rooms/${roomId}/me/wishes`, {
        method: 'POST',
        headers: { 'x-member-token': suToken },
        body: { text: `苏晴的愿望${i}` }
      });
      assert.equal(wRes.status, 201);
    }
    const w4 = await req(`/api/rooms/${roomId}/me/wishes`, {
      method: 'POST',
      headers: { 'x-member-token': suToken },
      body: { text: '第4条超限' }
    });
    assert.equal(w4.status, 400);

    // 5. Public plaza shows Suqing's wishes without pairing leak, Lin assists & decoy comments
    const pub1 = await req(`/api/rooms/${roomId}`);
    assert.equal(pub1.data.room.wishes.length, 3);
    const firstWish = pub1.data.room.wishes[0];
    assert.equal(firstWish.ownerName, '苏晴');

    const assistRes = await req(`/api/rooms/${roomId}/wishes/${firstWish.id}/assist`, {
      method: 'POST',
      headers: { 'x-member-token': linToken },
      body: { clientKey: 'lin-browser' }
    });
    assert.equal(assistRes.data.assistCount, 1);

    const commentRes = await req(`/api/rooms/${roomId}/wishes/${firstWish.id}/comments`, {
      method: 'POST',
      body: { text: '山顶我来请！', alias: '路过山友' }
    });
    assert.equal(commentRes.status, 201);

    // 6. Leader drops a member (who is not Lin) and repairs cycle
    const azhe = room.members.find((m) => m.name === '阿哲');
    const dropRes = await req(`/api/rooms/${roomId}/admin/drop`, {
      method: 'POST',
      headers: { 'x-leader-token': leaderToken },
      body: { memberId: azhe.id }
    });
    assert.equal(dropRes.status, 200);
    assert.equal(dropRes.data.room.stats.activeCount, 4);

    // 7. Lin submits a guess
    const guessRes = await req(`/api/rooms/${roomId}/me/guess`, {
      method: 'POST',
      headers: { 'x-member-token': linToken },
      body: { guessAngelId: suqing.id, guessReason: '路上一直偷看我' }
    });
    assert.equal(guessRes.status, 200);

    // 8. Leader reveals
    const revealRes = await req(`/api/rooms/${roomId}/admin/reveal`, {
      method: 'POST',
      headers: { 'x-leader-token': leaderToken }
    });
    assert.equal(revealRes.status, 200);
    assert.equal(revealRes.data.room.revealed, true);
    assert.equal(revealRes.data.room.revealData.cycles.length, 1);
    assert.equal(revealRes.data.room.revealData.cycles[0].length, 4);

    // 9. Leader destroys disposable room
    const delRes = await req(`/api/rooms/${roomId}`, {
      method: 'DELETE',
      headers: { 'x-leader-token': leaderToken }
    });
    assert.equal(delRes.status, 200);
    const afterDel = await req(`/api/rooms/${roomId}`);
    assert.equal(afterDel.status, 404);
  } finally {
    server.close();
    fs.rmSync(tmpFile, { force: true });
  }
});

test('EdgeOne Pages edge-functions onRequest adapter works end-to-end with KV binding', async () => {
  const kvMap = new Map();
  const mockKv = {
    async get(k) { return kvMap.has(k) ? kvMap.get(k) : null; },
    async put(k, v) { kvMap.set(k, v); },
    async delete(k) { kvMap.delete(k); }
  };

  async function callEdge(pathname, { method = 'GET', body = null, headers = {} } = {}) {
    const req = new Request(`https://demo.edgeone.app${pathname}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const res = await edgeOnRequest({ request: req, env: { ANGEL_KV: mockKv } });
    return { status: res.status, data: await res.json() };
  }

  const created = await callEdge('/api/rooms', {
    method: 'POST',
    body: {
      title: 'EdgeOne 实测局',
      leaderPin: '8888',
      rosterText: '1. 阿明\n2. 小红\n3. 大刚\n4. 小美',
      mode: 'single_cycle'
    }
  });
  assert.equal(created.status, 201);
  const { roomId, leaderToken } = created.data;

  const fetched = await callEdge(`/api/rooms/${roomId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.room.members.length, 4);

  const member = fetched.data.room.members[0];
  const claimed = await callEdge(`/api/rooms/${roomId}/claim`, {
    method: 'POST',
    body: { memberId: member.id, pin: '1357' }
  });
  assert.equal(claimed.status, 200);
  assert.ok(claimed.data.privateView.master.name);

  const revealed = await callEdge(`/api/rooms/${roomId}/admin/reveal`, {
    method: 'POST',
    headers: { 'x-leader-token': leaderToken }
  });
  assert.equal(revealed.status, 200);
  assert.equal(revealed.data.room.revealed, true);
});

