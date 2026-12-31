# Dune Rover (realistic version)

A 3D desert driving game built with three.js. Everything else (land, car, textures, sound) is generated in code.

    npm install
    node build.mjs      # writes ../dune-rover.html, a single file that opens with a double-click

- `src/world.js`  height map, sand and rock shading, tyre tracks, water, palms, rocks
- `src/car.js`    the pickup model and its two looks
- `src/drive.js`  suspension, tyre grip, engine, gearbox, collisions
- `src/sound.js`  engine, tyre, wind and water sound
- `src/main.js`   sky and time of day, camera, controls, map, rally
