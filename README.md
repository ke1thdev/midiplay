# MIDI Player

A lightweight, static MIDI player with synchronized lyrics and a note overview. It uses plain HTML, CSS, JavaScript, and the Web Audio API. No packages or build step are required.

## Use locally

Open index.html in a modern browser. Choose or drop a .mid or .midi file, then press Play. Click the note overview or use the position slider to seek.

The player supports Standard MIDI File formats 0 and 1. Lyrics must be included as timed MIDI lyric or text events. The built-in synthesizer approximates instrument sounds, so playback may differ from a soundfont-based player. MIDI files are processed in the browser.

## Appearance

The player follows the device's color preference on first visit. The sun/moon button saves the selected appearance in the browser when storage is available.

## Publish with GitHub Pages

1. Upload the contents of this folder to the root of a GitHub repository. Keep index.html, styles.css, theme.js, midi.js, synth.js, player.js, favicon.svg, and .nojekyll together.
2. Open the repository's Settings, then Pages.
3. Under Build and deployment, select Deploy from a branch.
4. Choose the main branch (or the branch you uploaded to) and /(root), then save.
5. Open the Pages URL shown in the settings after deployment finishes.

All site assets use relative paths so the player works at a repository subpath.

## Site details and SEO

The page title, description, author, Open Graph and Twitter metadata, and WebApplication structured data are in index.html. The current author is ke1th.dev. Update the author metadata, structured data, and footer credit together if you use a different name.

After choosing your public URL, add a canonical link and an og:url meta tag to index.html using the full URL of the published page. If you make a social preview image, add an og:image meta tag with its full public URL as well.

## Check the MIDI reader

With Node.js installed, run:

    node tests/midi.test.cjs

The tests use generated MIDI data and require no packages.

