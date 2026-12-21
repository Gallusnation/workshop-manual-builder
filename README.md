# Workshop Manual Builder

A modular Google Apps Script web app for managing woodworking blueprints, interactive 3D step previews, 1D linear timber and 2D sheet cutting optimizers, a standalone Offcuts Inventory, and offcut-first cut planning with one-click leftover capture.

Each user deploys their own copy into their own Google account. Saved blueprints (`WM_P_*`) and offcuts (`WM_OFFCUTS_V1_*`) live in your project's private `PropertiesService.getScriptProperties()` store, keeping your data completely separate from everyone else's.

## Prerequisites

- **Node.js 20+** and **Git**
- A Google account with the **Google Apps Script API** enabled at <https://script.google.com/home/usersettings>
- Google's `clasp` CLI:
  ```bash
  npm install -g @google/clasp
  clasp login
  ```

> **Note on `clasp` OAuth (2027 change):** Google's default OAuth client for `clasp` is scheduled to be disabled on **March 1, 2027**. After that (or earlier if you prefer), create a Desktop OAuth client in your own Google Cloud project with the Apps Script API enabled and authenticate using `clasp login --creds client_secret.json`.

## First-Time Setup (Self-Hosted)

1. **Clone this repository:**
   ```bash
   git clone [https://github.com/](https://github.com/)Gallusnation/workshop-manual-builder.git
   cd workshop-manual-builder
   ```

2. **Create your own Apps Script project:**
   - **Option A (CLI):** Create a fresh standalone web app project linked to `src/`:
     ```bash
     clasp create-script --type webapp --title "Workshop Manual Builder" --rootDir ./src
     ```
   - **Option B (Browser):** Create a blank project at <https://script.google.com>, copy its **Script ID** from **Project Settings**, copy `.clasp.json.example` to `.clasp.json`, and paste your Script ID in.

   *(Keep `.clasp.json` local — it is already listed in `.gitignore`.)*

3. **Check `src/appsscript.json`:**
   Confirm `"oauthScopes": []` is present (and adjust `timeZone` if you like) before pushing.

4. **Push the code to your Apps Script project:**
   ```bash
   clasp push
   ```
   *(If `clasp create-script` overwrote `src/appsscript.json`, restore it first with `git checkout -- src/appsscript.json` before running `clasp push`.)*

5. **Deploy as a Web App:**
   - Open your project at <https://script.google.com>.
   - Click **Deploy → New deployment → Select type: Web app**.
   - Set **Execute as: Me** and **Who has access: Only myself** (or **Anyone** if sharing with a household partner; if a partner hits a multi-account browser error, try Incognito or share the script file with them as a Viewer).
   - Bookmark your `/exec` URL on desktop and mobile.

## Creating New Plans (Blueprint JSON)

New builds are imported as validated JSON blueprints:

1. Open your deployed web app and click **Copy Gemini Prompt** on the start screen.
2. Paste the prompt into Gemini (or your preferred AI assistant) and describe what you want to build, including timber profiles and overall dimensions.
3. Paste the generated JSON back into the app and click **Validate & Build Manual**.
4. If the validator flags any span, overhang, collision, or support errors, click **Copy Error Report for Gemini** and paste it back to get a corrected blueprint.

For full field definitions, coordinate conventions, validator constraints (`fitsBetween`, `overhang`, `anchoredTo`), and a minimal working example, see [`BLUEPRINT_SCHEMA.md`](BLUEPRINT_SCHEMA.md).

## Pulling Future Updates

Because your blueprints and offcuts are stored in `ScriptProperties` rather than inside the code files, updating code preserves your saved data:

1. Back up your manuals and offcuts using the in-app **Export JSON** buttons before major updates.
2. Pull the latest changes and push to your Apps Script project:
   ```bash
   git pull
   clasp push
   ```
3. Publish a **New version** on your **existing** deployment so your `/exec` URL stays the same:
   - Browser: **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**
   - Or CLI: `clasp create-deployment --deploymentId <YOUR_DEPLOYMENT_ID>`

## File Structure (`src/`)

- `appsscript.json` — Manifest (`"oauthScopes": []`)
- `Code.js` — `doGet()`, `include()`, and isolated `ScriptProperties` storage endpoints
- `Index.html` — Thin HTML shell loading all partials via `<?!= include('...'); ?>`
- `Css_Main.html`, `Css_Offcuts.html` — Stylesheets
- `View_Manual.html`, `View_Offcuts.html` — View markup
- `Js_Core.html` — Shared state, caching, cloud sync, navigation, copy modal, utilities
- `Js_Validator.html` — Blueprint JSON validation
- `Js_Optimizers.html` — 1D & 2D cut optimizers, checklists & shopping list
- `Js_Viewer3D.html` — Three.js 3D step viewer
- `Js_Offcuts.html` — Offcuts Inventory CRUD, local cache & cloud sync
- `Js_OffcutReuse.html` — Offcut-first packing, one-click capture & rack deduction