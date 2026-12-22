# Anime Player Model — Vivi (AvatarSample_E)

Source: [Vivi.vrm / AvatarSample_E](https://github.com/madjin/vrm-samples/blob/e16eb187100149a315ad92c3c9968f1d5baa6c7d/vroid/beta/Vivi.vrm)
from the [madjin/vrm-samples](https://github.com/madjin/vrm-samples) mirror of
VRoid Project's bundled sample avatars.

License: **CC0 1.0** (public-domain dedication). VRoid/pixiv lists
AvatarSample_E ("Vivi") among the CC0 sample models, and the VRM embedded
metadata agrees. Attribution is not required, but CourtStorm credits VRoid
Project / pixiv as the creator and madjin/vrm-samples for the mirror.

The file `vivi.vrm` is the unmodified VRM 0.x download. It has a 101-bone raw
humanoid skeleton, MToon toon materials and a complete VRoid face/eye rig.

CourtStorm's runtime changes (`src/world/PlayerModel.js`):

- clones the VRM raw skeleton per player with `SkeletonUtils.clone`;
- removes VRM spring-collider and expression helper nodes (the game drives
  the raw skeleton directly and does not run VRM's spring/expression update);
- recolours the dress for the home (red) / away (cyan) teams using the MToon
  `litFactor` uniform with a flat white multiply texture, and recolours shoes
  from the game's shoe-tone setting;
- mirrors the procedural/CMU animation rig's joint rotations and limb
  directions onto the VRM skeleton, including A/T-pose rest correction.

The VRM is loaded at runtime with `@pixiv/three-vrm` (MIT). No VRoid
software, online service or account is required to run the game.
