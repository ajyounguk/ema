# Using Ema

Ema is a simple kanban board you set up your way, for anything you want to keep track of. This is the full guide to
using it. To install it, see the [README](../README.md#install). Connecting an AI assistant is optional and has
[its own page](mcp.md).

To follow along, run the demo (`npm run demo`). It seeds five made-up boards: Trip planning, Issues: web app, Tasks,
Monitoring findings and Presents. Log in as `demo` / `password`.

- [Stages and lanes](#stages-and-lanes)
- [Boards](#boards)
- [Cards](#cards)
- [Settings](#settings)
- [Fields](#fields)
- [Backup and restore](#backup-and-restore)
- [Login and board passwords](#login-and-board-passwords)

## Stages and lanes

A board has two directions, and they mean different things:

- **Stages** (shown as columns) are a card's **state**. Moving a card to the next stage is a step in its life: To do →
  Doing → Done, or Ideas → Booked. **Finished** stages are where work ends.
- **Lanes** (bands across the board) are a **group or kind** that a card mostly keeps: the trip a booking belongs
  to, Warnings / Info, who a present is for. Every board has at least one; with just one (called Main unless you rename
  it) there's no lane header and the board is a plain kanban.

Rule of thumb: if a card changes it often, it's a stage. If it changes rarely, it's a lane. If it's just a label to read
or filter on, make it a select field.

![The trip planning board: a lane for each trip, each repeating the stage titles, and picture cards with type, date and cost](screenshots/board.png)

Each lane repeats the stage titles with that lane's counts, so a tall board stays readable. Stages marked as done
(here Done and Skipped) look like any other stage.

## Boards

- **Switch boards** with the board title at the top left. It's a dropdown listing every board with its card count,
  plus **New board** and **Archived boards**.
- **New board** asks for a name, a one-line purpose, and the stages and lanes (none gives one lane, Main), one per line. A last stage
  called Done is ticked as a finished stage. Fields and the rest come later, in Settings.
- A board's **purpose** shows beside its title, as much as fits (hover for the rest). The **AI rules**
  are for MCP clients, not people, so they live in Settings rather than on the board.
- **The lane filter** (in the bar at the top, on a board with two or more lanes) shows **All** lanes or just one; **[** and **]** step
  through them. It's only for you, and lasts until you leave the tab. On a phone or in a narrow window it's behind the **sliders button**, with
  the text filter, light / dark and the purpose.
- **When a lane or text filter is hiding cards**, it's lit up in the bar. On a phone the sliders button gets a dot, and a line under the
  bar says what you're seeing: tap it there to show everything again.
- **The rest of the bar:** your login name opens **Your account** (log out, change your password); the moon switches between **light and dark** (remembered per browser); the **cog** opens the
  [settings](#settings). On a phone, your account is in the settings.

## Cards

- **Add a card** with the **+** by a stage's title, in any lane (it goes at the top of that stage). The card panel opens with every field, required ones marked. Type a title, fill in what you need and
  press **Add card** (or Enter in the title). Cancel or Esc and nothing is made.
- **Move a card** by dragging it to another stage or lane, or within a stage to reorder. On a phone, press and hold a
  card to pick it up (a quick swipe still scrolls), and hold it at the edge of the screen to bring in the next stage. Esc puts
  a card back. Or open the card and pick another stage or lane under its title.
- **Sort a stage** with the up and down arrows beside the **+**: pick what to sort by (the title, the date added, or a date, number, text or select
  field) and which way round, then **Sort**. It happens once: cards added later go to the top as usual, and you can drag cards
  wherever you like afterwards. Cards with nothing in that field go last, and a select follows the order of its options in the settings. On a board with lanes it sorts
  that stage in that lane, with any cards behind **Show more** or hidden by a filter. **Undo** is in the message that follows, for ten seconds or until you move a card.
- **Filter** (in the top bar) narrows the cards on screen by text. It finds what small cards leave out too. A stage shows 60 cards at a time; **Show more** loads
  the next 60.
- **Changes made elsewhere** (in another browser, on your phone, by an MCP client) show on the open board by themselves, within a second or so.
- **Open a card** by clicking it: a panel slides in from the right, with the card laid out to read.
- **Edit a card** with the **Edit** button at the foot of that panel.

![The new-card panel on the trip planning board: title, stage, lane and the board's fields, with Add card and Cancel](screenshots/new-card.png)

![An open card on the trip planning board: title, stage and lane, its photo and fields, with Edit and Archive at the foot](screenshots/card.png)

An open card shows what's filled in and leaves out empty fields. Without pressing Edit you can:

- pick another **stage** or **lane** under the title;
- tick a **checkbox** or a **checklist** item;
- add a **comment**, which shows who wrote it;
- open **History and details** at the bottom: who changed what and when, and the MCP client's id for the card if it has one.

These save straight away. **Esc** closes the card.

**Edit** turns the card into a form with everything on it: title, stage and lane, every field and the description
(Markdown). Nothing changes until you press **Save**; **Cancel** drops your edits and goes back to the card.
Esc does too, asking first if you have unsaved changes.

The **MCP client's id for this card** (`client_card_id` over MCP) is the client's own key, such as an issue key or a finding id. A client
that sends the same key again updates this card instead of adding a duplicate. You can't edit it here, and it's never shown on the card face, but the filter matches it.

**No silent overwrites.** If someone (or an MCP client) changes a card you're reading, it updates in front of you. If you're editing it,
a banner says so and what you typed stays; **Reload it** shows the new version and drops your edits. Saving over their change is refused.

**Archive** hides a card from the board without deleting it. **Settings → Archived cards** lists archived cards (with
a search) and restores them. It can also clear out a stage: archive every card in it that hasn't changed for N days. The
bin icon deletes a card for good, after a confirm.

## Settings

The cog at the right of the top bar opens the settings: a list of pages on the left, and the open one beside it. It
starts on the board you came from; the **Board** picker switches to another board and keeps the page. **Back to board** goes to
the board in the picker. On a phone the list is a screen of its own: tap a page, then **All settings** to go back.

![The settings of the trip planning board: the list of pages with the board picker, and the Stages page with a colour for each stage](screenshots/settings.png)

**Board settings**

- **Name & appearance:** name, purpose and **card size** (small, medium or large): how much the cards show. You choose the fields for each
  size in **Card fields**.
- **Stages:** rename, reorder, add, remove. Give a stage a **colour** (grey
  for none, or one of six): its title shows in it, with a bar of it across the top and a faint wash of it behind the
  stage. Uncoloured stages have a grey bar. Give it a **card size** of its own if its cards should show more or less than
  the rest of the board, such as small for a long Done stage. **Cards per row** (1 to 5)
  puts its cards side by side and makes the stage wider, to see more of a long stage at once. It's the most a row holds: a stage shows fewer when there
  isn't room, and a phone always shows one. Removing a
  stage that holds cards asks where to move them.
- **Card fields:** see [Fields](#fields).
- **Lanes:** one or more. A new lane starts empty; with two or more, each lane gets its header. Removing a lane that
  holds cards asks where to move them; the last lane can't be removed (rename it instead).
- **Archived cards:** see [Cards](#cards).
- **Board password:** see [Login and board passwords](#login-and-board-passwords).
- **History:** the last 30 changes to the board's settings and who made them, with the old text when the purpose or rules
  changed.
- **Archive or delete:** an archived board moves to **Archived boards**, where you can restore it. Deleting a board
  asks for your login password.

**App settings:** **Your account** (log out, change your password), **Backup & restore** (see [Backup and restore](#backup-and-restore)) and **Archived boards**.

**AI access over MCP**, only needed if an AI assistant or a script uses Ema:

- **AI rules for this board:** what an MCP client is told to read, with the purpose, before it adds or changes cards. Rules are
  guidance: Ema doesn't enforce them. **Finished stages** are the ones where work ends, so an MCP client can tell which cards are
  finished. **Who has access** lists the tokens that reach this board.
- **Access tokens:** see [Connecting an AI assistant](mcp.md).

**Help:** **User guide** opens this guide on GitHub, as it was at the version you're running, in a new tab.

**Reorder** stages, lanes and fields by dragging the grip at the left, with a mouse or a finger, or with the up and down
buttons. The name, purpose, card size and rules have a **Save** button, and leaving the page with unsaved edits asks first;
everything else saves at once.

**Esc** goes back to the board, like **Back to board**. In a box you've started changing that has no Save button, such as a
stage's name, the first Esc puts the old text back.

Every change, by hand or by an MCP client, goes into the history with who made it.

## Fields

Fields are what a card holds besides its title and description.

| Type | Holds | On the card face |
|---|---|---|
| text, long text | A line, or Markdown | The text |
| number, date | A number, a date | The value |
| select, multi-select | One or more options from a list | Chips |
| link | A web address | The link |
| image | A picture's web address (say, a photo of a place) | The picture, beside the title |
| checkbox | Yes / no | A tick |
| checklist | Items to tick | done/total |

![Field settings: one line per field, with the Type field open: name, options, colour swatches, a preview of the chips, and Required](screenshots/fields.png)

- In **Settings → Card fields** each field is one line: its chip colour, name, type and a summary. Click it to open its
  editor underneath, one field at a time. Retired fields are folded away at the bottom.
- **Required** means a new card can't be added without it.
- **What cards show**, under the fields, has a tick for each field at each card size. The title always shows, and opening a card shows
  everything. A card on the board shows its fields in the order they're listed here; drag a long text to the bottom of the list to keep it
  under the rest. With one short field or none, small cards are a list: one line each. A new field starts on large cards, on medium
  if it's one of the first three, and on small if it's the first (pictures and long text don't count there).
- **Images:** Ema stores only the address; your browser loads the picture from it. **Picture size** sets how big it is on the board: small,
  medium, or large (up to half the card). An open card shows the whole picture.
- **Checklists:** ticking an item on an open card saves straight away. Add, reword, reorder or remove items with Edit.
- **Chip colours** (select and multi-select): grey, a colour per option, or every chip in the field's own colour,
  picked from the swatches. Colours make the fields easy to tell apart at a glance.
- **Select options** are edited as a comma-separated list. If a change drops options that cards hold, Ema asks for
  each one: rename it to one of the new options (the cards follow), or clear it.
- **A field's type can't change.** Retire the field instead (it keeps its values and can be brought back) and add a
  new one. Only a retired field can be deleted.

## Backup and restore

In **Settings → Backup & restore**. A backup is everything in Ema in one file: every board, your login and access tokens.

- **Ema makes one every day** at 03:00 (or when it next starts) and keeps the last seven. It also makes one before an
  upgrade that changes the database, and before a restore. Those, and the ones you make with **Back up now**, stay until you
  delete them. If a daily backup fails, the page says why.
- **Keep a copy somewhere else:** the backups are in the same folder as Ema's data. **Download** one now and then. Keep it
  private: anyone who opens it can read every board, locked ones too. Downloading asks for your login password.
- **Restore** puts all of Ema back to how it was: every board, not just one. It asks for the login password you have now, backs
  up how things are first (so you can go back), then logs everyone out. Log in with the password you had when the backup
  was made. Board passwords go back too, and an access token you've deleted since works again: check **Access tokens** afterwards.
- **Restore from a file** takes a backup you downloaded, from this Ema or another one, and shows what's in it first.
- **A new Ema** can start from a backup: pick **Restore a backup** on the page that sets up the login. That's only there while
  Ema is empty.
- **Export as JSON** is every board and card in one readable file, for use in something else. It has no passwords or tokens in
  it, and can't be loaded back in. Locked boards are in it, so keep it private too.

## Login and board passwords

![The login page: login name, password and a Log in button](screenshots/login.png)

- **Login.** The first visit asks you to set up a login: a name and a password of at least 8 characters. After that
  every visit needs it. A login lasts 30 days from your last visit, per browser. Change the password or log out in
  **Settings → Your account**; changing it logs out every other browser.
- **Board passwords** are optional (at least 4 characters, set in a board's Settings). A locked board shows only its
  name until you unlock it: handy for, say, presents on a shared screen. An unlock lasts while you use the board, and
  ends after 30 minutes idle, with **Lock**, or when Ema restarts.
- **Wrong guesses** wait a second each. Five wrong in 15 minutes pause that login (or that board) for 5 minutes.
- **Forgotten?** Run a script on the server. It needs access to the database, not a password:

```sh
docker exec ema node bin/reset-login.js                    # removes the login; the next visit sets it up again
docker exec ema node bin/clear-board-password.js "Presents" # unlocks a board (by name or id)
```

Outside Docker: `node bin/reset-login.js [data folder]` (default `DATA_DIR`, then `./data`).

What these protect, and what they don't, is in the README under [Security](../README.md#security).
