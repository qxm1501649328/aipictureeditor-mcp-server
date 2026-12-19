import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { isLocalPath, prepareEdit } from '../dist/images.js';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64'
);
async function setup(t, key = '') {
  const events = [];
  const http = createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(405).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api/mcp/upload') {
      events.push({
        method: 'upload',
        auth: req.headers.authorization,
        valid: body.includes(png),
      });
      res.end(
        JSON.stringify({ url: `https://cdn.example/${events.length}.png` })
      );
      return;
    }
    const { id, method, params } = JSON.parse(body.toString());
    events.push({ method, params, auth: req.headers.authorization });
    if (id === undefined) {
      res.writeHead(202).end();
      return;
    }
    const result =
      method === 'initialize'
        ? {
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'fixture', version: '1' },
          }
        : method === 'tools/list'
          ? {
              tools: [
                {
                  name: 'edit_image',
                  inputSchema: {
                    type: 'object',
                    properties: {
                      prompt: { type: 'string' },
                      image_urls: { type: 'array' },
                    },
                    required: ['prompt', 'image_urls'],
                  },
                },
              ],
            }
          : { content: [{ type: 'text', text: 'ok' }] };
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${http.address().port}/api/mcp`;
  const client = new Client({ name: 'fixture', version: '1' });
  t.after(async () => {
    await client.close();
    http.closeAllConnections();
    http.close();
  });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
      env: { AIPICTUREEDITOR_MCP_URL: endpoint, AIPICTUREEDITOR_API_KEY: key },
    })
  );
  return { client, events };
}
test('local paths include file URLs and Windows paths, never HTTP or data URLs', () => {
  for (const path of [
    '~/photo.jpg',
    './a.png',
    '/a.png',
    'C:\\images\\a.png',
    'file:///tmp/a.png',
  ])
    assert.equal(isLocalPath(path), true);
  for (const url of [
    'https://cdn.example/x',
    'http://localhost',
    'data:image/png,x',
  ])
    assert.equal(isLocalPath(url), false);
});
test('stdio lists tools without a key and refuses execution before accessing files', async (t) => {
  const { client, events } = await setup(t);
  const { tools } = await client.listTools();
  assert.ok(tools[0].inputSchema.properties.image_paths);
  assert.deepEqual(tools[0].inputSchema.required, ['prompt']);
  const result = await client.callTool({
    name: 'edit_image',
    arguments: { image_paths: ['missing.png'] },
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /AIPICTUREEDITOR_API_KEY/);
  assert.ok(
    events.every(
      (e) => !e.auth && e.method !== 'tools/call' && e.method !== 'upload'
    )
  );
});
test('stdio uploads local references first, forwards URLs in order and preserves ordinary calls', async (t) => {
  const dir = await mkdtemp(join(process.cwd(), '.images-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'image.png');
  await writeFile(path, png);
  const { client, events } = await setup(t, 'test-key');
  await client.listTools();
  const result = await client.callTool({
    name: 'edit_image',
    arguments: {
      prompt: 'brighten',
      image_paths: [path],
      image_urls: ['https://example.com/image.png', path],
    },
  });
  assert.equal(result.content[0].text, 'ok');
  assert.deepEqual(
    events.slice(-3).map((e) => e.method),
    ['upload', 'upload', 'tools/call']
  );
  assert.ok(events.slice(-3).every((e) => e.auth === 'Bearer test-key'));
  assert.ok(events.filter((e) => e.method === 'upload').every((e) => e.valid));
  const forwarded = events.at(-1).params.arguments;
  assert.equal(forwarded.prompt, 'brighten');
  assert.ok(!('image_paths' in forwarded));
  assert.equal(forwarded.image_urls.length, 3);
  assert.equal(forwarded.image_urls[0], 'https://example.com/image.png');
  assert.ok(forwarded.image_urls.every((url) => url.startsWith('https://')));
  await client.callTool({
    name: 'get_task_status',
    arguments: { task_id: 'abc' },
  });
  assert.equal(events.at(-1).params.arguments.task_id, 'abc');
});
test('missing, oversized and disguised local files are rejected before upload', async (t) => {
  const dir = await mkdtemp(join(process.cwd(), '.images-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'input.jpg');
  const read = () =>
    prepareEdit({ image_paths: [path] }, new URL('http://127.0.0.1:1'), 'key');
  await assert.rejects(read(), /ENOENT/);
  await writeFile(path, 'not an image');
  await assert.rejects(read(), /Unsupported image/);
  await writeFile(path, Buffer.alloc(10 * 1024 * 1024 + 1));
  await assert.rejects(read(), /10 MB/);
});
