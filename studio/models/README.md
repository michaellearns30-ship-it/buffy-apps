# Player model

Walk mode loads `studio/models/player.glb` (this folder) when the file is there.
If the file is missing, the studio draws its own simple grey body instead, so
nothing breaks.

## To use Mike's mannequin

1. Put `mannequin.glb` in this folder and name it `player.glb`.
2. The file must have:
   - **one skinned mesh** (a mesh with a skeleton and skin weights);
   - **the same size and pose as the placeholder**: 1.7 units tall, 1.56 units
     wide with the arms out (T-pose), feet at the ground (y = 0), facing +Z;
   - **two animation clips named `Walking` and `Running`** (exact names,
     capital first letter).
3. Reload the studio page. No code change is needed. Tap **Walk**.

## What the studio does with the file

- It reads the mesh, the skeleton and the clips from the GLB.
- Walking plays the `Walking` clip. Holding Run plays the `Running` clip.
  Clip speed is scaled to the walk speed (0.7 units per second) and the run
  speed (2.2 units per second).
- A clip named `Idle` is optional. If it is there, it plays when standing
  still. If it is not there, the body holds its last step pose.
- Materials: the studio reads the flat base colour of each material. Textures
  are not loaded, so a plain grey or plain coloured material is best.
- If the file is missing or cannot be read, the studio uses the built-in grey
  body.
