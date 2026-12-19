# Attack library

The live bullet presets and the 16 practice attacks are maintained in `public/config.js` (`BULLET_TYPES` and `VARIETY_ATTACKS`). They remain part of `/play`.

`ultra-mode/` holds the former beta mode's 1,000 generated attack patterns and their names. This source is not loaded or served by the game. To reuse it, load `public/config.js`, `ultra-mode/names.js`, and `ultra-mode/patterns.js` before `public/script.js`, then deliberately register the mode and decide how players should access it.

`node tools/ultra-test.js` still exercises the archived attack generator against the current game engine.
