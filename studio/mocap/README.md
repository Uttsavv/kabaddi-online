# Real mocap on the athlete rig

`retarget.js` maps any humanoid mocap (Mixamo FBX, Unity/CMU FBX, CMU BVH) onto the Quaternius rig by matching bone directions in world space, so A-pose vs T-pose rests don't matter. Knees and elbows keep their hinge plane.

Run: put sources in a jobs file (`{"kind":"fbx"|"bvh","file":...,"name":"MC_..."}`), then `node rt/run.mjs rt/jobs.json out/mocap.glb`, then `node build.mjs`. Clips named `MC_*` show up in the studio under "Real mocap".

`kabaddi_mocap.glb` has 3 CMU clips today (subjects 135 and 85, via the jp.keijiro.cmu-mocap package). CMU data is free for commercial use.
