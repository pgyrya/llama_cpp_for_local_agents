#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { loadConfig } from './config.mjs';
import { createMcpServer } from './tools.mjs';

function jsonRpcError(res, status, code, message) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }));
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, Mcp-Protocol-Version, Content-Type');
}

async function readJson(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : undefined;
}

/** Build (but do not start) the HTTP server. Exported for tests. */
export function createHttpServer(config, toolDeps) {
  const sessions = new Map(); // id -> { transport, server, lastSeen }

  const reaper = setInterval(() => {
    const cutoff = Date.now() - config.sessionIdleMs;
    for (const [id, s] of sessions) if (s.lastSeen < cutoff) s.transport.close().catch(() => {});
  }, Math.max(1000, Math.min(60_000, config.sessionIdleMs))).unref();

  const http = createServer(async (req, res) => {
    setCors(res);
    const path = (req.url || '').split('?')[0];
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    if (path === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return void res.end(JSON.stringify({ ok: true, sessions: sessions.size }));
    }
    if (path !== '/' && path !== '/mcp') return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not Found');

    const sessionId = req.headers['mcp-session-id'];
    try {
      if (req.method === 'POST') {
        const body = await readJson(req);
        let entry = sessionId ? sessions.get(sessionId) : undefined;
        if (!entry) {
          if (sessionId) return jsonRpcError(res, 404, -32001, 'Session not found');
          if (body?.method !== 'initialize') return jsonRpcError(res, 400, -32000, 'Bad Request: Session ID required');
          const server = createMcpServer(config, toolDeps);
          const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => randomUUID(),
            onsessioninitialized: (id) => sessions.set(id, entry),
          });
          entry = { transport, server, lastSeen: Date.now() };
          transport.onclose = () => {
            if (transport.sessionId) sessions.delete(transport.sessionId);
            server.close().catch(() => {});
          };
          await server.connect(transport);
        }
        entry.lastSeen = Date.now();
        return void (await entry.transport.handleRequest(req, res, body));
      }

      const entry = sessionId ? sessions.get(sessionId) : undefined;
      if (!sessionId) return jsonRpcError(res, 400, -32000, 'Bad Request: Session ID required');
      if (!entry) return jsonRpcError(res, 404, -32001, 'Session not found');
      if (req.method === 'GET' || req.method === 'DELETE') {
        entry.lastSeen = Date.now();
        return void (await entry.transport.handleRequest(req, res));
      }
      res.writeHead(405, { 'Content-Type': 'text/plain' }).end('Method Not Allowed');
    } catch (error) {
      if (!(error instanceof SyntaxError) && !error.status) console.error('[web-search-mcp] request error:', error);
      if (!res.headersSent) {
        if (error instanceof SyntaxError) jsonRpcError(res, 400, -32700, 'Parse error');
        else if (error.status === 413) jsonRpcError(res, 413, -32000, error.message);
        else jsonRpcError(res, 500, -32603, 'Internal server error');
      }
    }
  });

  http.on('close', () => {
    clearInterval(reaper);
    for (const s of sessions.values()) s.transport.close().catch(() => {});
  });
  return http;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const http = createHttpServer(config);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => http.close(() => process.exit(0)));
  http.listen(config.port, config.host, () => {
    console.log(`[web-search-mcp] MCP endpoint http://${config.host}:${config.port}/mcp ; SearXNG ${config.searxngUrl}`);
  });
}
