# Application screenshots

`take.mjs` takes the website's pictures of FrameTrail (everything in `images/app/`) from the current FrameTrail code, with the data of [FrameTrail-Examples](https://github.com/OpenHypervideo/FrameTrail-Examples). Run it again after a FrameTrail release that changes the interface.

```
node dev/screenshots/take.mjs                        # every shot
node dev/screenshots/take.mjs --only login,export    # some of them
node dev/screenshots/take.mjs --list                 # the shots, their data set and what they show
node dev/screenshots/take.mjs --ref v1.5.7           # FrameTrail as of a tag instead of its working tree
```

All options are listed at the top of `take.mjs`.

## What it needs

- **Node 22** or newer. No packages: the script drives the browser itself (`cdp.mjs`).
- **Google Chrome**, installed in the usual place (or `CHROME=/path/to/chrome`).
- The **FrameTrail** and **FrameTrail-Examples** repositories next to this one (`../frametrail`, `../FrameTrail-Examples`), or `--frametrail` and `--examples`.
- A **local web server with PHP** that serves this repository, with `.htaccess` files allowed. The default address is `https://localhost/FrameTrail/<this folder>/dev/screenshots/.work/` (a self-signed certificate is fine); give another with `--base`. PHP's built-in server will not do: it cannot serve parts of a file, which moving around in a film needs.
- **yt-dlp** and **curl**, once, for the examples whose film is on YouTube, Vimeo or another site (see below). Without them those shots show the embedded player.
- **ffmpeg**, only for the `frametrail-ui` shot (the loop on the home page), and FrameTrail's `scripts/pairing-broker.mjs`, which the `pairing` shot starts on port 8787.

## How it works

For each data set a shot uses, the script puts together a FrameTrail install of its own in `dev/screenshots/.work/<set>/`: a copy of FrameTrail's `src/` without its `_data`, plus the `_data` of one example (and the example's `extensions/` folder). That is the use the examples are made for, so the install runs unchanged, in server mode, and the whole interface is there: the examples' own pages run without a server, where Administration, Manage Users, Create Hypervideo and Import are missing. The script signs in with the examples' demo account, and where a picture needs it, changes the copy (a few more users, the pairing broker's address). The pairing dialog's pictures show a made-up address (`example.org`) in its link and QR code instead of the local one; the phone opens the real link. `dev/` is closed to the web by `dev/.htaccess`; `.work/` opens itself again with an `.htaccess` of its own and is removed when the script is done (`--keep` keeps it). Nothing is written into the FrameTrail or the FrameTrail-Examples repository.

**Films.** An embedded YouTube player draws its own title, play arrow and "More videos" over a paused film, and does not show the frame the film was moved to. So for the hypervideos a data set names in `films`, the film is fetched once into `dev/screenshots/.cache/` (about 950 MB for the seven in use, three of them the long films of the investigative examples; a film on Vimeo is fetched through its player address, as its page there asks for an account) and played from the install as a file. Both folders are in `.gitignore`.

**Pictures** of the whole window are 16:9: the window is 1600 × 900, a desktop browser's, and they are WebP at twice its pixels (`--format png` for PNG, which weighs five to ten times as much with a film frame in it). A shot sets another window only where its picture is a part of the page that needs the room (a dialog, the wizard's card), and a panel that scrolls in the window is taken in full as a picture of its own (`…-panel.webp`). The link preview picture `og.png` is a PNG of 1200 × 630, because not every site that shows link previews reads WebP; its window is 1600 × 840 at 0.75 times the pixels, so that it shows the player as `player.webp` does, only smaller.

**`frametrail-ui.png` and `frametrail-ui.mp4`** are the two pictures of the editor the site has had since March, taken again in the same format: the MP4 is the loop on the home page, with a hotspot that pulses and blinks and is not part of the example (`shots.mjs` adds it, with the place, size and colour measured in the old file). The loop is as long as one pulse and one blink of FrameTrail's hotspots, 1.8 seconds since v1.5.7, so it has no seam; the shot stops with an error when FrameTrail renames their animations. It is not tracked by git (`*.mp4` is ignored): upload it by hand.

## The files

- `take.mjs`: reads the options, builds the installs, starts Chrome and runs the shots.
- `shots.mjs`: the data sets and the shots. This is the file to change.
- `app.mjs`: what a shot needs to know about FrameTrail (signing in, waiting for the player, edit modes, dialogs).
- `cdp.mjs`: the browser driver (go to an address, run an expression, wait, click, type, take a picture).

## Adding or changing a shot

A shot is an entry in `SHOTS` in `shots.mjs`:

```js
{
    id: 'export', set: 'dna', shows: 'The Export dialog',
    async run(ft, page) {
        await ft.player(1, { time: 71 });      // hypervideo 1, started and paused at 71 s
        await ft.edit();                       // into the editor; ft.edit('overlays') for a mode
        await page.click('.exportButton');
        await ft.dialog();                     // waits for the dialog
        await ft.snap('dialog[open]', { pad: 20 });   // images/app/export.webp: the dialog and 20 px around it
    }
}
```

`ft.snap()` without a selector photographs the whole window; `{ name }` gives a further picture of the same shot its own name. `size: [width, height]` and `scale` set the window where 1600 × 900 will not do. A new data set is one line in `SETS`: the example's folder and, when its film is on YouTube, `films: [<hypervideo id>]`.

A picture of what one person sees of another needs both signed in at once. `const ada = await ft.as(ADA)` starts a second browser, signs that account in at the same install and gives its `ft` (`ada.player(1)`, `ada.edit('overlays')`, `ada.page`); the shot's own page stays the demo account, and `ft.snap()` photographs it. The accounts must be able to sign in: the set `team` gives two of its people the demo account's password. See the shot `collab-locked`.

When a shot fails, run it alone with `--keep`: the script then leaves `.work/failed-<id>.png`, a picture of the page at that moment (and `failed-<id>-2.png` and so on for the further pages of the shot), and the install can be opened in a browser at the `--base` address. `--headed` shows the browser window while it runs. A selector that no longer matches is the usual reason after a FrameTrail release; FrameTrail's own names for things are in its `src/player/modules/*/module.js`.

## After a FrameTrail release

1. Run every shot. A shot that fails names what it waited for; `--keep` leaves a picture of that moment.
2. Copy `images/app/frametrail-ui.mp4` and `images/app/frametrail-ui.png` to `images/` (the home page plays the copy; the MP4 goes to the server by hand). When the MP4 changed, raise the `?v=` of its address in `index.html`, or browsers keep playing the old loop.
3. `node dev/check-pages.mjs --fix` sets the `width` and `height` of the pictures on the pages: dialogs and panels change their size from release to release.
4. Look at every picture next to its `alt` text and caption on the pages. What the helpers in `app.mjs` rely on has changed before without a shot failing: the tab an edit mode opens on, a sign FrameTrail shows on the video when it plays or pauses, the class of its start screen. A picture that shows something else than its caption says is the usual sign.

