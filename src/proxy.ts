import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { prepareEdit } from './images.js';

const identity = { name: 'aipictureeditor-mcp-server', version: '0.1.0' };
function localTool(tool: Tool): Tool {
  if (tool.name !== 'edit_image') return tool;
  const input = tool.inputSchema;
  const images = {
    type: 'array',
    items: { type: 'string', minLength: 1 },
    minItems: 1,
    maxItems: 16,
  };
  return {
    ...tool,
    description: `${tool.description ?? ''} Upload only local images explicitly chosen by the user. Supply image_paths or image_urls.`,
    inputSchema: {
      ...input,
      required: input.required?.filter((k) => k !== 'image_urls'),
      properties: {
        ...input.properties,
        image_urls: {
          ...images,
          description: 'HTTPS URLs or local image paths.',
        },
        image_paths: {
          ...images,
          description: 'Local image paths to upload, up to 10 MB each.',
        },
      },
      anyOf: [{ required: ['image_urls'] }, { required: ['image_paths'] }],
    },
  };
}
export function createProxy(
  apiKey?: string,
  url = 'https://aipictureeditor.net/api/mcp'
) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'https:' &&
    !(
      endpoint.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    )
  )
    throw new Error('Use HTTPS or a local development endpoint.');
  const key = apiKey?.trim();
  const server = new Server(identity, { capabilities: { tools: {} } });
  let connection: Promise<Client> | undefined;
  async function connect() {
    const client = new Client(identity);
    await client.connect(
      new StreamableHTTPClientTransport(endpoint, {
        requestInit: {
          redirect: 'error',
          headers: key ? { Authorization: `Bearer ${key}` } : {},
        },
      })
    );
    return client;
  }
  function remote() {
    connection ??= connect().catch((error) => {
      connection = undefined;
      throw error;
    });
    return connection;
  }
  server.onclose = () => {
    void connection?.then((client) => client.close()).catch(() => {});
  };
  server.setRequestHandler(ListToolsRequestSchema, async (request) => {
    const result = await (await remote()).listTools(request.params);
    return { ...result, tools: result.tools.map(localTool) };
  });
  server.setRequestHandler(
    CallToolRequestSchema,
    async ({ params }, { signal }) => {
      try {
        if (!key)
          throw new Error(
            'Set AIPICTUREEDITOR_API_KEY from https://aipictureeditor.net/settings/api-keys and restart your MCP client.'
          );
        const args =
          params.name === 'edit_image'
            ? await prepareEdit(params.arguments, endpoint, key)
            : params.arguments;
        return await (await remote()).callTool(
          { ...params, arguments: args },
          undefined,
          { signal, timeout: 100000 }
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Could not complete the image request.';
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: key ? message.replaceAll(key, '[redacted]') : message,
            },
          ],
        };
      }
    }
  );
  return server;
}
