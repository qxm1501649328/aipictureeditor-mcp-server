# AI Picture Editor MCP server

Generate and edit images from an MCP client with [AI Picture Editor](https://aipictureeditor.net). Tasks use the same credits, moderation and history as the web editor.

[Create an API key](https://aipictureeditor.net/settings/api-keys) with a paid account. Administrators also have access. The secret appears once. Store it in your client's private settings and keep it out of source control. Discovery works without a key. Every tool call requires one.

## Choose a connection

- **Streamable HTTP** works with direct public HTTPS image URLs. Connect to `https://aipictureeditor.net/api/mcp` with `Authorization: Bearer <YOUR_API_KEY>`. The service also accepts `X-API-Key`.
- **Local stdio** supports local images as well as URLs. Install Node.js 22 or later and run `npx -y @aipictureeditor/mcp-server` with `AIPICTUREEDITOR_API_KEY` set. The process uploads selected files to AI Picture Editor before editing. Review tool calls that reference local paths.

Replace `<YOUR_API_KEY>` in the examples and restart your client after changing its configuration. Choose one connection per client.

### Claude Desktop

Add this entry to `claude_desktop_config.json`. Merge it into an existing `mcpServers` object if needed.

```json
{
  "mcpServers": {
    "aipictureeditor": {
      "command": "npx",
      "args": ["-y", "@aipictureeditor/mcp-server"],
      "env": { "AIPICTUREEDITOR_API_KEY": "<YOUR_API_KEY>" }
    }
  }
}
```

### Claude Code

Use one of these commands in a private shell.

```sh
claude mcp add --transport http aipictureeditor https://aipictureeditor.net/api/mcp --header "Authorization: Bearer <YOUR_API_KEY>"
```

```sh
claude mcp add --transport stdio -e AIPICTUREEDITOR_API_KEY="<YOUR_API_KEY>" aipictureeditor -- npx -y @aipictureeditor/mcp-server
```

### Cursor

Add the following to `~/.cursor/mcp.json`. For local files, use the Claude Desktop example in the same file.

```json
{
  "mcpServers": {
    "aipictureeditor": {
      "url": "https://aipictureeditor.net/api/mcp",
      "headers": { "Authorization": "Bearer <YOUR_API_KEY>" }
    }
  }
}
```

### VS Code

Open **MCP: Open User Configuration** and add the following. VS Code prompts for your key.

```json
{
  "inputs": [
    { "id": "ape-key", "type": "promptString", "description": "AI Picture Editor API key", "password": true }
  ],
  "servers": {
    "aipictureeditor": {
      "type": "http",
      "url": "https://aipictureeditor.net/api/mcp",
      "headers": { "Authorization": "Bearer ${input:ape-key}" }
    }
  }
}
```

### Antigravity

Open the MCP configuration editor and merge this into `mcp_config.json`. The Claude Desktop stdio configuration also works here.

```json
{
  "mcpServers": {
    "aipictureeditor": {
      "serverUrl": "https://aipictureeditor.net/api/mcp",
      "headers": { "Authorization": "Bearer <YOUR_API_KEY>" }
    }
  }
}
```

## Tools

| Tool | Usage |
| --- | --- |
| `list_models` | Find recommended image models, supported aspect ratios, sizes and credit costs. |
| `get_account_credits` | Check your balance and API access. |
| `generate_image` | Supply a `prompt` and optionally a `model`, `aspect_ratio` and `resolution` from the catalog. |
| `edit_image` | Supply a `prompt` and `image_urls`. The local server also accepts `image_paths` and local paths inside `image_urls`. |
| `get_task_status` | Supply your `task_id` to check progress and retrieve approved image URLs. |

For example, call `edit_image` through stdio with the following arguments.

```json
{
  "prompt": "Restore natural skin tones and keep the original film grain.",
  "preset": "colorize",
  "image_paths": ["~/Pictures/portrait.jpg"],
  "wait": false
}
```

Edits accept JPEG, PNG, WebP, GIF, HEIC and HEIF uploads up to 10 MB per file. Models may impose additional restrictions. When both arrays are present, `image_urls` comes first. Use direct HTTPS links without redirects. Presets include `remove_object`, `remove_background`, `remove_watermark`, `face_restore`, `upscale`, `colorize`, `inpaint`, `photo_to_anime`, `photo_to_cartoon` and `enhance`.

Both image tools wait up to 45 seconds by default. Set `wait_timeout_seconds` to a value from 0 to 55 or use `wait: false`. If the status is `processing`, call `get_task_status` after five seconds with the same task ID. Resubmitting creates a separate billable task.

Each account can have five active keys, five concurrent image tasks, ten submissions per rolling minute and twenty uploads per rolling minute. Revoke lost keys in [Settings](https://aipictureeditor.net/settings/api-keys).

## Development

Run `npm install`, `npm run build` and `npm test`. Start the compiled server with `node dist/cli.js`. For a trusted test service, set `AIPICTUREEDITOR_MCP_URL` to its full MCP endpoint. The proxy sends credentials to this endpoint and uploads to `/api/mcp/upload` on the same origin. HTTP is accepted only on loopback.

MIT licensed.
