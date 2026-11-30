# Multiworld Vote - Twitch extension

A video overlay: while voting is open, viewers see a **Vote** button over the stream. It opens
the game list (category tabs and search), and each viewer gets 1-5 votes on different games. The
Multiworld Wheel page (Chat votes tab) runs it: the list, votes per viewer, start/end, results.

Parts:

- `frontend/` - the overlay Twitch hosts (zip it with `perl extension/build.pl <server address>`).
- `worker.js` - the vote server, a Cloudflare Worker with a D1 database.

## 1. Vote server (Cloudflare, free)

1. dash.cloudflare.com > **Storage & Databases > D1** > Create database, name `multiworld-votes`.
2. **Workers & Pages** > Create > Worker > name `multiworld-votes` > Deploy.
3. Edit code: replace everything with `worker.js`, Deploy.
4. The worker > **Settings > Bindings** > Add > D1 database: variable name `DB`, database `multiworld-votes`.
5. **Settings > Variables and Secrets** > Add:
   - `EXT_CLIENT_ID` (Text): the extension's Client ID (step 2.3)
   - `EXT_SECRET` (Secret): the extension secret (step 2.4)
   - `STREAMER_KEY` (Secret): a long password you make up; the wheel page needs it too
6. Opening the worker's address should show `{"ok":true,...}`.

## 2. Extension (dev.twitch.tv/console/extensions)

1. Create Extension, type **Video - Fullscreen** and **Mobile**.
2. Version settings:
   - Asset Hosting: Video - Fullscreen viewer path `overlay.html`, Mobile path `overlay.html`,
     Config path `config.html`.
   - Capabilities: **Allowlist for URL Fetching Domains** = the worker's address.
3. Client ID: shown on the extension's settings page.
4. Extension Settings > **Extension Secrets**: copy the secret.
5. Files: upload `multiworld-vote-frontend.zip`, then **Move to Hosted Test**.
6. Install it on your channel (Status > View on Twitch and Install), then Creator Dashboard >
   Extensions > My Extensions > Activate as **Overlay 1**.

Until Twitch approves it (Submit for Review), only the extension's testers see it.

## 3. Wheel page

Chat votes tab > **Twitch extension**: vote server address, channel ID (shown at the bottom of the
vote panel when you watch your own channel), streamer key > Save and test.
