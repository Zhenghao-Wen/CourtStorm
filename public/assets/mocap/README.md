# CMU Basketball Mocap Clips

These GLB files are the **31-joint source skeleton** clips from:

- [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/)
- [codepawl/cmu-mocap-glb](https://huggingface.co/datasets/codepawl/cmu-mocap-glb) (GLB adaptation)

The database was created with funding from NSF EIA-0196217. CMU motion capture
data is free for research and may be included in commercially sold products,
but the data itself may not be resold directly, even in converted form. See the
[CMU mocap FAQ](https://mocap.cs.cmu.edu/faqs.php) for the exact terms.

## Clips used by CourtStorm

| File | Motion |
| --- | --- |
| `140_07-idle_skeleton.glb` | Idle |
| `06_01-walk_skeleton.glb` | Walk |
| `102_10-runningnoball_skeleton.glb` | Run without ball |
| `06_04-basketball-forward-dribble_skeleton.glb` | Forward dribble |
| `06_06-basketball-backward-dribble_skeleton.glb` | Backward dribble |
| `102_22-defensivestraightnostop_skeleton.glb` | Defensive slide |
| `124_05-basketball-jump-shot_skeleton.glb` | Jump shot |
| `124_06-basketball-lay-up_skeleton.glb` | Layup |

Only the skeleton and animation channels are shipped; the demo character mesh
is not used. `src/world/Mocap.js` samples these skeletons in the browser and
applies their joint directions to the procedural CourtStorm rig, which is then
mirrored onto the 101-bone VRoid Vivi VRM in `src/world/PlayerModel.js`.
Idle, Walk, Run, dribble, defensive slide, jump-shot and layup clips all drive
the anime skeleton.
