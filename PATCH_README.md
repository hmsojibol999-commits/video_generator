# Pixabay-only patch — apply to existing video_generator repository

This archive is an overlay patch, not a replacement copy of the entire repository. Extract it into the existing `~/projects/video_generator` folder (the folder that contains `.git/`). It updates the footage source to Pixabay only, adjusts the GitHub Actions workflow and setup files, and adds Pixabay mapping tests.

After extraction, read `SETUP.md` and run the test commands before pushing.

Important: add the API key as a GitHub repository secret named exactly `PIXABAY_API_KEY`. Do not put the real key in this archive or commit it.
