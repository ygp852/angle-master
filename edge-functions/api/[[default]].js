import { handleApiRequest } from '../../src/core/api-handler.js';

/**
 * 腾讯云 EdgeOne Pages 边缘函数入口（自动接管所有 /api/* 请求）
 * 在 EdgeOne Pages 控制台绑定 KV Storage 命名空间，变量名填：ANGEL_KV
 */
function createEdgeKvStore(kv) {
  return {
    async get(roomId) {
      if (!roomId) return null;
      const raw = await kv.get(`room:${String(roomId).trim().toUpperCase()}`);
      return raw ? JSON.parse(raw) : null;
    },
    async save(room) {
      const key = `room:${room.id}`;
      const val = JSON.stringify(room);
      try {
        // 日抛房间默认保留 7 天自动清理
        await kv.put(key, val, { expirationTtl: 7 * 24 * 3600 });
      } catch {
        await kv.put(key, val);
      }
      return room;
    },
    async delete(roomId) {
      await kv.delete(`room:${String(roomId).trim().toUpperCase()}`);
      return true;
    }
  };
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-member-token, x-leader-token'
      }
    });
  }

  // 同时兼容 context.env.ANGEL_KV 与全局绑定 globalThis.ANGEL_KV
  const kv = (env && env.ANGEL_KV) || globalThis.ANGEL_KV;
  if (!kv) {
    return new Response(
      JSON.stringify({
        error: '尚未在腾讯云 EdgeOne Pages 控制台绑定 KV 存储（变量名请设为 ANGEL_KV）'
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      }
    );
  }

  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });

  let body = {};
  if (request.method === 'POST' || request.method === 'PUT') {
    body = await request.json().catch(() => ({}));
  }

  const result = await handleApiRequest(
    {
      method: request.method,
      pathname: url.pathname,
      headers,
      body
    },
    createEdgeKvStore(kv)
  );

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}
