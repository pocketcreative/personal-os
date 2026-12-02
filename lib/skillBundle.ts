// The client skills bundle (migration 0043). The zip itself is built on the
// Mac by scripts/push-skill-files.mjs and stored in the private `skill-files`
// bucket; the public route only checks the share and hands out a short-lived
// signed link to it, so no zip work or large response runs on Vercel.
export const SKILL_FILES_BUCKET = 'skill-files';
export const BUNDLE_ZIP_PATH = '_bundle/acquire-clients-skills.zip';
export const BUNDLE_LINK_SECONDS = 600;
