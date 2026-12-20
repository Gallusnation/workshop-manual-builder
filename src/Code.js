/**
 * Workshop Manual Builder — Zero-Scope Cloud Storage Backend
 * Stores validated woodworking JSON blueprints inside Script Properties using
 * Gzip compression + automatic 7.5 KB chunking.
 * Requires ZERO Google Drive, Sheets, or account data OAuth scopes.
 */

const INDEX_KEY = 'WM_PROJECTS_INDEX';
const CHUNK_PREFIX = 'WM_P_';
const CHUNK_SIZE = 7500;           // Safely below the 9 KB per-property limit
const MAX_TOTAL_BYTES = 480000;    // Safely below the 500 KB total store limit
const MAX_RAW_JSON_BYTES = 250000; // Per-project uncompressed sanity cap

function doGet(e) {
  const tpl = HtmlService.createTemplateFromFile('Index');
  tpl.initialProjectId = (e && e.parameter && e.parameter.project)
    ? String(e.parameter.project).replace(/[^a-zA-Z0-9_-]/g, '')
    : '';

  return tpl.evaluate()
    .setTitle('Workshop Manual Builder')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Lists all saved project metadata + current Script Properties usage.
 */
function listProjects() {
  const props = PropertiesService.getScriptProperties();
  const index = readIndex_(props);
  index.sort(function(a, b) {
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });

  return {
    projects: index,
    storage: getStorageStats_(props)
  };
}

/**
 * Loads, reassembles, and decompresses a single saved blueprint by ID.
 */
function loadProject(projectId) {
  const id = sanitizeId_(projectId);
  if (!id) throw new Error('Invalid project ID.');

  const props = PropertiesService.getScriptProperties();
  const index = readIndex_(props);
  const entry = index.find(function(item) { return item.id === id; });
  if (!entry) throw new Error('Saved project not found.');

  let encoded = '';
  for (let i = 0; i < entry.chunks; i++) {
    const part = props.getProperty(chunkKey_(id, i));
    if (part === null) {
      throw new Error('Project data is incomplete (missing chunk ' + i + ').');
    }
    encoded += part;
  }

  const rawBytes = Utilities.base64Decode(encoded);
  // Apps Script Utilities.ungzip requires the 'application/x-gzip' MIME type
  const gzBlob = Utilities.newBlob(rawBytes, 'application/x-gzip', id + '.json.gz');
  const rawJson = Utilities.ungzip(gzBlob).getDataAsString('UTF-8');
  const prettyJson = JSON.stringify(JSON.parse(rawJson), null, 2);

  return {
    id: entry.id,
    title: entry.title,
    updatedAt: entry.updatedAt,
    json: prettyJson
  };
}

/**
 * Minifies, Gzip-compresses, chunks, and saves a validated blueprint to Script Properties.
 */
function saveProject(jsonString, existingId) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) {
    throw new Error('Blueprint JSON cannot be empty.');
  }
  if (Utilities.newBlob(jsonString).getBytes().length > MAX_RAW_JSON_BYTES) {
    throw new Error('Blueprint exceeds the 250 KB uncompressed size cap.');
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    throw new Error('Invalid JSON payload: ' + err.message);
  }

  const title = (parsed.project && parsed.project.title)
    ? String(parsed.project.title).trim().slice(0, 80)
    : 'Untitled Project';

  // Minify + Gzip + Base64 to maximize Script Properties capacity
  const compactJson = JSON.stringify(parsed);
  const rawBytes = Utilities.newBlob(compactJson, 'application/json').getBytes().length;
  const gzBlob = Utilities.gzip(Utilities.newBlob(compactJson, 'application/json', 'bp.json'));
  const encoded = Utilities.base64Encode(gzBlob.getBytes());

  const chunks = [];
  for (let offset = 0; offset < encoded.length; offset += CHUNK_SIZE) {
    chunks.push(encoded.slice(offset, offset + CHUNK_SIZE));
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const index = readIndex_(props);
    const id = existingId ? sanitizeId_(existingId) : generateId_();
    if (!id) throw new Error('Invalid project ID.');

    const existingIdx = index.findIndex(function(item) { return item.id === id; });
    const oldEntry = existingIdx >= 0 ? index[existingIdx] : null;

    // Check remaining quota before writing
    const currentStats = getStorageStats_(props);
    const oldBytes = oldEntry ? (oldEntry.storedBytes || 0) : 0;
    let newBytes = 0;
    const batch = {};
    for (let i = 0; i < chunks.length; i++) {
      const k = chunkKey_(id, i);
      batch[k] = chunks[i];
      newBytes += k.length + chunks[i].length;
    }

    if ((currentStats.usedBytes - oldBytes + newBytes + 250) > MAX_TOTAL_BYTES) {
      throw new Error('Cloud storage is nearly full (500 KB Apps Script limit). Delete an old manual or export a JSON backup first.');
    }

    const updatedAt = new Date().toISOString();
    const nextEntry = {
      id: id,
      title: title,
      updatedAt: updatedAt,
      chunks: chunks.length,
      rawBytes: rawBytes,
      storedBytes: newBytes
    };

    if (existingIdx >= 0) {
      index[existingIdx] = nextEntry;
    } else {
      index.push(nextEntry);
    }

    const serializedIndex = JSON.stringify(index);
    if (serializedIndex.length > 8500) {
      throw new Error('Project index limit reached. Please delete unused manuals.');
    }

    batch[INDEX_KEY] = serializedIndex;
    props.setProperties(batch, false);

    // Clean up any leftover trailing chunks if the updated blueprint shrank
    if (oldEntry && oldEntry.chunks > chunks.length) {
      for (let j = chunks.length; j < oldEntry.chunks; j++) {
        props.deleteProperty(chunkKey_(id, j));
      }
    }

    return {
      id: id,
      title: title,
      updatedAt: updatedAt,
      storage: getStorageStats_(props)
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Deletes a saved project and all of its chunks from Script Properties.
 */
function deleteProject(projectId) {
  const id = sanitizeId_(projectId);
  if (!id) throw new Error('Invalid project ID.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const index = readIndex_(props);
    const idx = index.findIndex(function(item) { return item.id === id; });
    if (idx === -1) throw new Error('Project not found.');

    const entry = index[idx];
    for (let i = 0; i < entry.chunks; i++) {
      props.deleteProperty(chunkKey_(id, i));
    }

    index.splice(idx, 1);
    props.setProperty(INDEX_KEY, JSON.stringify(index));

    return {
      deletedId: id,
      storage: getStorageStats_(props)
    };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Internal Helpers ---------- */

function readIndex_(props) {
  const raw = props.getProperty(INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function getStorageStats_(props) {
  const all = props.getProperties();
  let usedBytes = 0;
  Object.keys(all).forEach(function(k) {
    usedBytes += k.length + String(all[k] || '').length;
  });
  return {
    usedBytes: usedBytes,
    maxBytes: MAX_TOTAL_BYTES
  };
}

function chunkKey_(id, index) {
  return CHUNK_PREFIX + id + '_' + index;
}

function sanitizeId_(id) {
  const clean = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean.length >= 4 && clean.length <= 48 ? clean : '';
}

function generateId_() {
  const shortUuid = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  return 'p_' + shortUuid;
}

// =========================================================================
// OFFCUTS INVENTORY CLOUD STORAGE (Stored in WM_OFFCUTS_* — isolated from projects)
// =========================================================================
function getOffcuts() {
  var props = PropertiesService.getScriptProperties();
  var count = parseInt(props.getProperty('WM_OFFCUTS_COUNT') || '0', 10);
  var updatedAt = props.getProperty('WM_OFFCUTS_UPDATED') || '';
  if (!count || count <= 0) {
    return { items: [], updatedAt: updatedAt };
  }
  var chunks = [];
  for (var i = 0; i < count; i++) {
    var part = props.getProperty('WM_OFFCUTS_' + i);
    if (part) chunks.push(part);
  }
  var raw = chunks.join('');
  if (!raw) return { items: [], updatedAt: updatedAt };
  try {
    var parsed = JSON.parse(raw);
    return { items: Array.isArray(parsed) ? parsed : [], updatedAt: updatedAt };
  } catch (e) {
    return { items: [], updatedAt: updatedAt };
  }
}

function saveOffcuts(jsonString) {
  var items = JSON.parse(jsonString || '[]');
  if (!Array.isArray(items)) {
    throw new Error('Offcuts payload must be a JSON array.');
  }
  var serialized = JSON.stringify(items);
  var chunkSize = 7500;
  var props = PropertiesService.getScriptProperties();
  var oldCount = parseInt(props.getProperty('WM_OFFCUTS_COUNT') || '0', 10);
  var newCount = serialized.length > 0 ? Math.ceil(serialized.length / chunkSize) : 0;
  var updatedAt = new Date().toISOString();

  var toSet = {
    WM_OFFCUTS_COUNT: String(newCount),
    WM_OFFCUTS_UPDATED: updatedAt
  };
  for (var i = 0; i < newCount; i++) {
    toSet['WM_OFFCUTS_' + i] = serialized.slice(i * chunkSize, (i + 1) * chunkSize);
  }
  props.setProperties(toSet, false);

  for (var j = newCount; j < oldCount; j++) {
    props.deleteProperty('WM_OFFCUTS_' + j);
  }

  return { ok: true, count: items.length, updatedAt: updatedAt };
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// =========================================================================
// OFFCUTS INVENTORY CLOUD STORAGE (ISOLATED NAMESPACE: WM_OFFCUTS_V1_*)
// =========================================================================
const WM_OFFCUTS_PREFIX_ = 'WM_OFFCUTS_V1_';
const WM_OFFCUTS_CHUNK_SIZE_ = 7000;

function getOffcutsStorageSummary_(props) {
  const all = props.getProperties();
  let usedBytes = 0;
  Object.keys(all).forEach(function (k) {
    usedBytes += Utilities.newBlob(k + String(all[k] || '')).getBytes().length;
  });
  return {
    usedBytes: usedBytes,
    maxBytes: 512000
  };
}

function getOffcutsInventory() {
  const props = PropertiesService.getScriptProperties();
  const count = parseInt(props.getProperty(WM_OFFCUTS_PREFIX_ + 'COUNT'), 10) || 0;
  const fallbackTs = props.getProperty(WM_OFFCUTS_PREFIX_ + 'TS') || null;

  if (count <= 0) {
    return {
      items: [],
      updatedAt: fallbackTs,
      storage: getOffcutsStorageSummary_(props)
    };
  }

  let raw = '';
  for (let i = 0; i < count; i++) {
    const chunk = props.getProperty(WM_OFFCUTS_PREFIX_ + 'CHUNK_' + i);
    if (chunk === null) {
      throw new Error('Offcuts inventory data is incomplete (missing chunk ' + i + ').');
    }
    raw += chunk;
  }

  const parsed = JSON.parse(raw);
  const items = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray(parsed.items) ? parsed.items : []);

  return {
    items: items,
    updatedAt: (parsed && parsed.updatedAt) || fallbackTs,
    storage: getOffcutsStorageSummary_(props)
  };
}

function saveOffcutsInventory(payloadJson) {
  if (typeof payloadJson !== 'string' || !payloadJson.trim()) {
    throw new Error('Invalid offcuts payload.');
  }

  // Validate JSON before touching ScriptProperties
  const parsed = JSON.parse(payloadJson);
  const items = Array.isArray(parsed)
    ? parsed
    : (parsed && Array.isArray(parsed.items) ? parsed.items : null);

  if (!items) {
    throw new Error('Offcuts payload must contain an items array.');
  }

  const nowIso = new Date().toISOString();
  const normalizedPayload = JSON.stringify({
    version: 1,
    updatedAt: nowIso,
    items: items
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const prevCount = parseInt(props.getProperty(WM_OFFCUTS_PREFIX_ + 'COUNT'), 10) || 0;

    const chunks = [];
    for (let i = 0; i < normalizedPayload.length; i += WM_OFFCUTS_CHUNK_SIZE_) {
      chunks.push(normalizedPayload.substring(i, i + WM_OFFCUTS_CHUNK_SIZE_));
    }

    const toSet = {};
    for (let i = 0; i < chunks.length; i++) {
      toSet[WM_OFFCUTS_PREFIX_ + 'CHUNK_' + i] = chunks[i];
    }
    toSet[WM_OFFCUTS_PREFIX_ + 'COUNT'] = String(chunks.length);
    toSet[WM_OFFCUTS_PREFIX_ + 'TS'] = nowIso;

    // Second argument `false` explicitly prevents deleting any other ScriptProperties
    props.setProperties(toSet, false);

    // Remove stale trailing chunks strictly within WM_OFFCUTS_V1_CHUNK_*
    for (let i = chunks.length; i < prevCount; i++) {
      props.deleteProperty(WM_OFFCUTS_PREFIX_ + 'CHUNK_' + i);
    }

    return {
      updatedAt: nowIso,
      count: items.length,
      storage: getOffcutsStorageSummary_(props)
    };
  } finally {
    lock.releaseLock();
  }
}