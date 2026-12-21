# Blueprint JSON Schema

Workshop Manual Builder renders 3D step-by-step instructions, cutting lists, and 1D/2D cut layouts from a single JSON blueprint object. Every blueprint passes through `Js_Validator.html` before building the manual.

> **Tip:** You don't need to write JSON by hand. On the app's start screen, click **Copy Gemini Prompt** to paste the schema rules directly into Gemini (or another LLM), describe what you want to build, and paste the output back in. If any geometry checks fail, click **Copy Error Report for Gemini** and paste it back to auto-fix the dimensions.

---

## Coordinate System & Geometry Rules

All coordinates and dimensions are in **millimetres (`mm`)**:

- **Axes:** `X` = left → right (width), `Y` = floor → up (height), `Z` = back wall → front (depth).
- **`pos` is the minimum corner, not the centre:** A part occupies `[pos[0] .. pos[0] + size[0]]` on X, `[pos[1] .. pos[1] + size[1]]` on Y, and `[pos[2] .. pos[2] + size[2]]` on Z.
- **Floor plane (`Y = 0`):** No part may extend below `Y = 0`.
- **Back wall plane (`Z = 0`):** When `room.backWall` is enabled (the default unless set to `false`), no part may extend behind `Z = 0`.
- **No floating parts:** Every part must touch the floor (`Y = 0`), be explicitly anchored to a wall/floor via `anchoredTo`, or connect through touching faces back to a grounded/anchored part.
- **No 3D collisions:** Parts cannot physically overlap in 3D space unless explicitly exempted with `allowOverlapWith` (for example, rebates or housed joints).
- **100% step coverage:** Every part `id` in `parts[]` must appear in `steps[].addParts` **exactly once** (no unassigned or duplicate step parts).

---

## Top-Level Structure

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `project` | `object` | Yes | Project metadata (`title`, optional `description` and `targetDimensions`). |
| `room` | `object` | No | Optional wall reference guides (`backWall`, `leftWall`, `rightWall`, `width`, `wallHeight`, `studSpacing`). |
| `tools` | `string[]` | No | List of tools required for the build. |
| `hardware` | `array` | No | Fixings and consumables — either strings or `{ "name": "...", "qty": "..." }` objects. |
| `parts` | `object[]` | Yes | Non-empty list of all physical pieces (and optional pre-existing room context). |
| `steps` | `object[]` | Yes | Non-empty ordered list of build steps referencing part IDs. |

### `project`

```json
"project": {
  "title": "1600mm Workshop Bench",
  "description": "38x89mm CLS frame with solid oak worktop",
  "targetDimensions": { "x": 1600, "y": 900, "z": 620 }
}
```

- `title` *(required)*: Display name used in the booklet, saved projects list, and shopping list.
- `targetDimensions` *(optional)*: If supplied, the validator checks that the overall assembled bounding box matches `{ x, y, z }`.

### `room` *(optional)*

```json
"room": {
  "backWall": true,
  "leftWall": false,
  "rightWall": false,
  "width": 1600,
  "wallHeight": 2110,
  "studSpacing": 400
}
```

- `width`: Used as the reference plane when any part sets `"anchoredTo": "right_wall"`. (Falls back to `project.targetDimensions.x`, then the maximum X extent of all parts.)

---

## `parts[]` Object Reference

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `id` | `string` | Yes | Unique identifier (e.g. `"leg_fl"`, `"shelf_top"`). Referenced by `steps` and constraints. |
| `name` | `string` | Yes | Human-readable label shown on cutting lists and 3D step callouts. |
| `material` | `string` | Yes | Timber or sheet specification (e.g. `"38x89mm CLS"`, `"18mm Birch Ply"`, `"18x44mm PSE"`). Clear standard naming ensures accurate **Offcuts Rack** matching. |
| `pos` | `[x, y, z]` | Yes | Bottom-back-left corner position in `mm`. |
| `size` | `[x, y, z]` | Yes | Positive dimensions `[width, height, depth]` in `mm`. |
| `type` | `"linear"` \| `"sheet"` | No | Explicitly routes the part to the **1D Linear Timber** or **2D Sheet Goods** optimizer. If omitted, inferred from `material`/dimensions. |
| `preExisting` | `boolean` | No | Set `true` for existing walls, battens, appliances, or fixtures shown for 3D context. Excluded from cut optimizers and shopping lists. |
| `color` | `string` | No | Hex colour for the 3D viewer (e.g. `"#cfa678"`). |
| `anchoredTo` | `string` \| `string[]` | No | Marks wall/floor-fixed parts for support-graph validation: `"back_wall"` (`Z=0`), `"left_wall"` (`X=0`), `"right_wall"` (`X=room.width`), or `"floor"` (`Y=0`). |
| `fitsBetween` | `object` | No | Validates exact clear span and flush alignment between two parts: `{ "axis": "x"\|"y"\|"z", "from": "idA", "to": "idB" }`. |
| `overhang` | `object` | No | Validates worktop/surface overhangs relative to supporting parts: `{ "relativeTo": ["leg_fl", "leg_fr"], "front": 20, "left": { "min": 0, "max": 50 } }`. Supports `left`, `right`, `front`, `back`. |
| `allowOverlapWith` | `string[]` | No | Array of part IDs allowed to intersect this part (e.g. for housed joints, rebates, or notches). |

### Material Naming Tips (for Offcuts Rack Reuse)

When **Use Workshop Offcuts** is enabled, the optimizer matches parts to your Offcuts Rack by **material family** and **cross-section / thickness (±1mm)**. Using consistent material names improves automatic matching:

- **Linear timber:** `38x89mm CLS`, `38x63mm CLS`, `18x44mm PSE`, `25x50mm Treated Batten`, `40mm Solid Oak`
- **Sheet goods:** `18mm Birch Ply`, `12mm Hardwood Ply`, `18mm MDF`, `18mm MR MDF`, `18mm OSB3`

---

## `steps[]` Object Reference

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `title` | `string` | Yes | Short step heading. |
| `description` | `string` | Yes | Practical assembly instructions for this step. |
| `addParts` | `string[]` | Yes | Part IDs installed during this step (highlighted in amber in the 3D viewer). |
| `hardware` | `string` | No | Fixings used specifically in this step (e.g. `"8x 64mm pocket screws + PVA glue"`). |
| `tip` | `string` | No | Optional callout box for alignment checks or build tips. |

---

## Minimal Valid Example

Paste this into the app to verify the schema end-to-end:

```json
{
  "project": {
    "title": "Simple Wall-Mounted Shelf",
    "description": "800mm birch ply shelf supported by a rear wall batten and two side brackets",
    "targetDimensions": { "x": 800, "y": 150, "z": 250 }
  },
  "room": {
    "backWall": true,
    "wallHeight": 2000,
    "studSpacing": 400
  },
  "tools": [
    "Mitre saw or hand saw",
    "Combi drill & spirit level",
    "Stud finder"
  ],
  "hardware": [
    { "name": "5 x 80mm wood screws (into wall studs)", "qty": "4" },
    { "name": "4 x 40mm wood screws", "qty": "8" }
  ],
  "parts": [
    {
      "id": "wall_batten",
      "name": "Rear Wall Ledger Batten",
      "material": "25x50mm PSE",
      "type": "linear",
      "pos": [0, 82, 0],
      "size": [800, 50, 25],
      "color": "#cfa678",
      "anchoredTo": "back_wall"
    },
    {
      "id": "bracket_left",
      "name": "Left Support Bracket",
      "material": "18mm Birch Ply",
      "type": "sheet",
      "pos": [40, 0, 0],
      "size": [18, 82, 220],
      "color": "#d6b588",
      "anchoredTo": "back_wall"
    },
    {
      "id": "bracket_right",
      "name": "Right Support Bracket",
      "material": "18mm Birch Ply",
      "type": "sheet",
      "pos": [742, 0, 0],
      "size": [18, 82, 220],
      "color": "#d6b588",
      "anchoredTo": "back_wall"
    },
    {
      "id": "shelf_top",
      "name": "Top Shelf Panel",
      "material": "18mm Birch Ply",
      "type": "sheet",
      "pos": [0, 132, 0],
      "size": [800, 18, 250],
      "color": "#e2c799"
    }
  ],
  "steps": [
    {
      "title": "Fix Rear Ledger & Brackets to Wall",
      "description": "Level the 800mm batten on the back wall and fix into studs. Fit the left and right ply brackets flush underneath the batten.",
      "addParts": ["wall_batten", "bracket_left", "bracket_right"],
      "hardware": "4x 5x80mm wall screws",
      "tip": "Check level across the top of the batten before driving the final screw."
    },
    {
      "title": "Mount the Shelf Panel",
      "description": "Rest the 800x250mm birch ply panel flush against the back wall on top of the ledger and secure down into the batten and brackets.",
      "addParts": ["shelf_top"],
      "hardware": "8x 4x40mm wood screws"
    }
  ]
}
```