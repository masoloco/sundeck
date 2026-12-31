# Vesper

A warm front panel for your Spotify, played in the browser. No build step: open `index.html` from any static server.

- `music/` signs in, reads the library and plays. It never touches the page.
- `app/` is the interface. `app/demo.js` is a pretend Spotify: open the page with `?demo` to look around without an account.
- `npm test` checks the music side.

Spotify only allows sign-in from addresses listed as redirect URIs in its developer dashboard, and playing in the page needs Spotify Premium.
