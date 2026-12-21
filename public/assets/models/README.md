# Basketball Player Model

Source: [Basketball Player](https://vinish.dev/free-3d-models/athletes) by
[vinish.dev](https://vinish.dev/), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Credit line used in CourtStorm:

> "Basketball Player" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0.

Changes made for CourtStorm:

- recoloured the kit, trim, headband, shoes and skin/hair to match teams and
  individual roster entries;
- hid the built-in basketball so the game's own physics ball is used;
- replaced the mesh's own locomotion clips with the game-driven animation
  layer (native Idle/Walk/Run for off-ball movement, retargeted mocap and
  procedural clips for ball-handling, shooting, defense and special actions).

The file `basketball-player.glb` is the unmodified download from the source;
all adaptation is done at runtime in `src/world/PlayerModel.js`.
