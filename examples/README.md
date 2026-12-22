# Stdio host examples

Use absolute paths. Run the matching pair command once in a terminal before registering each profile. The profile is a local file name. Create an independent grant inside FlowTime for each host.

## Codex

```sh
./flowtime-mcp-macos-arm64 pair codex
codex mcp add flowtime -- "$PWD/flowtime-mcp-macos-arm64" serve codex
codex mcp list
```

## Claude Code

```sh
./flowtime-mcp-macos-arm64 pair claude
claude mcp add --transport stdio --scope user flowtime -- "$PWD/flowtime-mcp-macos-arm64" serve claude
```

## Antigravity and compatible JSON hosts

Pair a profile named antigravity. Merge this entry into the MCP server list. Adjust the executable path and host-specific configuration keys as necessary.

```json
{
  "mcpServers": {
    "flowtime": {
      "command": "/absolute/path/to/flowtime-mcp-macos-arm64",
      "args": ["serve", "antigravity"]
    }
  }
}
```

On Windows a JSON path looks like `"C:\\Tools\\flowtime-mcp-win-x64.exe"`. For VS Code use its MCP configuration format with a top-level servers key and type stdio.
