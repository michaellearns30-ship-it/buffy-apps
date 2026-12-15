# Player model

Walk mode loads `studio/models/player.glb` (this folder) when the file is there.
If the file is missing, the studio draws its own simple grey body instead, so
nothing breaks.

## Size

Studio scale: 1 unit = 2 m (same scale as the map). An adult 1.75 m tall is
0.875 units. Studio doors are 1.12 to 1.33 units tall (2.2 to 2.7 m), so the
person's head is below the door top.

- The built-in grey body is 0.875 units tall.
- A loaded `player.glb` can be any size. On load the studio measures it,
  scales it to 0.875 units tall and moves it so its feet sit on the ground
  (y = 0). Height is measured in the file's rest pose, so an arms-out T-pose
  with feet at the bottom gives the best result.

## To use Mike's mannequin

1. Put `mannequin.glb` in this folder and name it `player.glb`.
2. The file must have:
   - **one skinned mesh** (a mesh with a skeleton and skin weights);
   - **feet at the bottom of the rest pose, facing +Z** (the studio does not
     turn the model around; it does fix the size and the ground height);
   - **two animation clips named `Walking` and `Running`** (exact names,
     capital first letter).
3. Reload the studio page. No code change is needed. Tap **Walk**.

## What the studio does with the file

- It reads the mesh, the skeleton and the clips from the GLB.
- It scales the model to 1.75 m (0.875 units) and sets its feet on the ground.
- The left stick sets the speed: half push walks, further out runs faster.
  The `Walking` and `Running` clips are blended by speed, and their playback
  speed follows the walk speed (0.7 units per second) and the run speed
  (2.2 units per second).
- A clip named `Idle` is optional. If it is there, it plays when standing
  still. If it is not there, the body holds its last step pose.
- Materials: the studio reads the flat base colour of each material. Textures
  are not loaded, so a plain grey or plain coloured material is best.
- If the file is missing or cannot be read, the studio uses the built-in grey
  body.
