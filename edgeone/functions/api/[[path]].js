import { handleApiRequest } from '../../../src/core/api-handler.js';

/**
 * 腾讯云 EdgeOne Pages 边缘函数适配入口（零服务器部署）
 * 部署前在 EdgeOne Pages 控制台绑定名为 ANGEL_KV 的 KV Namespace 即可。
 */
function createEdgeKvStore(kv) {
  return {
    async get(roomId) {
      if (!roomId) return null;
      const raw = await kv.get(`room:${String(roomId).trim().toUpperCase()}`);
      return raw ? JSON.parse(raw) : null;
    },
    async save(room) {
      // 日抛房间默认保留 7 天自动过期
      await kv.put(`room:${room.id}`, JSON.stringify(room), { expirationTtl: 7 * 24 * 3600 });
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
  const kv = env && env.ANGEL_KV;
  if (!kv) {
    return new Response(JSON.stringify({ error: '尚未在 EdgeOne 控制台绑定 ANGEL_KV 存储空间' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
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
