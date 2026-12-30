# SKYBOUND — Tablet browser test

This branch preserves the existing browser-based game from `main` and adds a GitHub Pages deployment workflow. It does not replace the Unity migration or change the default branch.

## Play on an Android tablet

1. Open the deployed GitHub Pages URL in Chrome.
2. Rotate the tablet to landscape; the game currently requires landscape orientation.
3. Tap **Start Flight**.
4. Use the on-screen stick to pitch and roll, the rudder slider for yaw, and the throttle slider on the right.
5. Use the gear, flaps, spoilers and brake controls as needed.

## Deployment setup (one-time repository setting)

In the repository, open **Settings → Pages → Build and deployment**, choose **GitHub Actions** as the source, and save. The workflow then deploys this branch whenever a commit is pushed to `tablet-playable`, or when manually run from the Actions tab.

GitHub Pages publishes public websites. Do not put secrets or private data in this branch.

## Scope and honest status

- The game entry point is the existing root `index.html`; its embedded Three.js runtime and game code are preserved.
- This is a browser test build, not a Unity build.
- No claim is made that the existing aircraft physics are certified or that tablet performance has been measured.
- The Unity project remains on `unity-migration`; the original `main` branch is untouched.
