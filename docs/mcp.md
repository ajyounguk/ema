# Connecting an AI assistant (MCP)

Optional: Ema is a complete board without it. This page is for letting an AI assistant or a script read and work your
boards over MCP. For what that's good for, see the [README](../README.md#bring-your-ai-assistant-if-you-like);
for using the boards yourself, the [user guide](guide.md).

- [Connect](#connect)
- [Access levels and tools](#access-levels-and-tools)
- [An example](#an-example)
- [What an MCP client should know](#what-an-mcp-client-should-know)

## Connect

Ema serves MCP at `/mcp` (Streamable HTTP). MCP is the only interface for anything outside Ema; the REST API is the
web UI's own.

1. Open the settings (the cog, top right) → **Access tokens** and make a token for the MCP client. Give it
   a name (it signs everything the MCP client does in the history), an access level, and the boards it may use.
2. Copy the token when it's shown: it is shown once, and Ema keeps only a hash. The page also gives a ready
   `.mcp.json`.
3. Add it to the MCP client. For a Claude Code project, in its `.mcp.json` (keep this file out of git):

```json
{
  "mcpServers": {
    "ema": {
      "type": "http",
      "url": "http://your-server:3000/mcp",
      "headers": { "Authorization": "Bearer ema_…" }
    }
  }
}
```

![The access tokens in the settings: two tokens with their access and boards, and the form for a new one](screenshots/tokens.png)

## Access levels and tools

An MCP client sees only the boards its token allows (others answer "not found") and only the tools its access allows.
Change a token's access or boards, or revoke it, on the same page.

| Access | What the MCP client can do | Tools |
|---|---|---|
| read | List boards; read a board's purpose, rules, stages, lanes and fields; list and read cards; read the history; export a board | `list_boards`, `get_board`, `list_cards`, `get_card`, `get_history`, `export_board` |
| write | Also add, edit, move, comment on, archive, restore and delete cards | `create_card`, `update_card`, `move_card`, `comment_card`, `archive_card`, `restore_card`, `delete_card` |
| settings | Also create, change and archive boards, and change their stages, lanes and fields | `create_board`, `update_board`, `archive_board`, `restore_board`, `add_stage`, `update_stage`, `remove_stage`, `add_lane`, `update_lane`, `remove_lane`, `add_field`, `update_field`, `delete_field` |

## An example

A CI job asks Claude to file a failing test. With a write token for the issues board, Claude:

1. calls `get_board` on "Issues: web app" and reads its rules ("MCP client's id = the issue key, re-send to update…")
   and its fields;
2. calls `create_card` with the title, the fields by name, and the issue key as its own id for the card:

```json
{
  "board": "Issues: web app",
  "title": "Checkout fails when the basket has more than 50 items",
  "stage": "Backlog",
  "lane": "Expedite",
  "fields": { "Priority": "P1", "Kind": ["bug"], "Component": "Billing" },
  "client_card_id": "WEB-231"
}
```

The card appears on the board signed with the token's name. When the next run fails the same way, Claude sends the
same `client_card_id` and Ema updates that card instead of adding a second one.

![The card on the issues board, open: priority, kind, component and details, and comments from the CI agent and from a person](screenshots/issue.png)

## What an MCP client should know

The server's instructions tell the MCP client this too.

- **Read `get_board` first.** A board's purpose and rules say how it's meant to be used. The board is the instruction
  manual: nothing board-specific is built into the server.
- **Names work everywhere.** Boards, stages, lanes and fields can be given by name, and card fields are read and
  written by name, e.g. `{"Priority": "P1", "Estimate": 3}`.
- **Your own ids stop duplicates.** Give each card one (`client_card_id`), one you can work out again, such as
  an issue key or a finding id, rather than a random one. Creating a card with an id that's already on the board updates
  that card instead, so a job can re-send what it found. The other card tools take it too, in place of Ema's own id, so closing a
  finding is one call: `move_card` with `{"card": "WEB-231", "stage": "Done"}` (add `board` if the same id is on more than one).
  Without `board`, only active boards are searched; if the card is only on an archived board, the reply names that board. An archived card stays archived when its id is re-sent (the
  reply says so); call `restore_card` to bring it back. Cards made by hand have none: matching those (say, by title)
  is the MCP client's job.
- **Ask only for the cards you need.** `list_cards` filters by stage, lane, text, last change and field values, and a card has to
  match all of them. For example, P1 and P2 issues due by the end of the year:
  `{"board": "Issues: web app", "fields": {"Priority": ["P1", "P2"], "Due": {"to": "2026-12-31"}}}`.

  | Field type | Filter by |
  |---|---|
  | select, multiselect | an option, or a list of options (any of them) |
  | number, date | a value, or a range: `{"from": …, "to": …}`, either end alone will do, both included |
  | text, longtext, link, image | part of the text, in any case |
  | checkbox | `true`, or `false` (not ticked) |
  | any | `null`: the field is empty |
- **Versions stop overwrites.** `update_card` needs the card's version as last read. If someone changed it since, the
  call is refused and the MCP client reads it again.
