# 3D character

The desk hero has two halves:

- `desk.js` builds the scene: colours and materials, eyes, glasses, laptop, stickers, desk items, lights and the camera path. Edit it and reload.
- `sculpt.mjs` shapes the soft parts: face, lips, brows, beard, moustache, hair, hands, clothes and the car. After editing it, run `bash tools/character/build.sh` (Node, no packages) to rebuild `assets/models/avatar.bin`.

Where to look in `sculpt.mjs`:

| To change | Edit |
| --- | --- |
| Face, nose, ears | `parts`, `nose`, `ear` |
| Lips | `lips` |
| Moustache | `tacheLine` (its path), `tacheWide` (its thickness) |
| Beard | `cheekLine`, `beard`, `bristles` |
| Hair | `hairline`, `swept`, `nape` |
| Car | `carDeck`, `carRoof`, `carWide`, `carCabin` |

After changing `desk.js` or `style.css`, raise its `?v=` number in `index.html` so browsers fetch the new file.
