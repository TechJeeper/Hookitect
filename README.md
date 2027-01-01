# Hookitect

**[hookitect.app](https://hookitect.app)**

Build crochet patterns visually. Drag stitches, rounds, row counts, gauge and yarn onto a live 3D workspace, then get the written pattern.

It is a static site with no build step, no accounts and no server. Designs are saved in the browser and shared as codes. It installs as an app on phones, tablets and computers, and works offline.

## Put it on GitHub Pages

1. Create a GitHub repository and push this folder to its `main` branch.
2. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Run the **Deploy to GitHub Pages** workflow, or push again.

The workflow runs the tests, then fills in the site's public address so link previews show the picture. "Deploy from a branch" also works, but previews on some apps will then have no picture.

## Run it on your computer

Browsers won't load modules from `file://`, so use any static server, for example `npx serve`, or `python -m http.server`.

Tests need Node 22 or later and nothing else:

    node --test tests/engine.test.mjs

## What it does

- **Guided** mode has the basic stitches, tips and one-click fixes when stitch counts don't add up.
- **Studio** mode adds post stitches, shells, clusters and more, exact part positions, and typed shorthand.
- **Custom stitches** are combined from other stitches, with a 3D preview and written instructions.
- **Patterns** come in US or UK terms with materials, yarn estimate, size, how to make every stitch, and assembly. Copy, print, or download as a web page or Markdown.
- **Import** turns written patterns, from a PDF, a web page or pasted text, into designs you can change. You see how every row was read first.
- **Charts** show the same design in stitch symbols, with starting chains, joins and a key to the symbols. Zoom in, play them stitch by stitch, or save them as SVG.
- **Borders** of single crochet follow the shape of any flat piece, slanted sides included, with the corners worked out for you.
- **Shapes** such as balls, tubes and cones can be added at a size you choose in centimeters.
- **Swatches** of any size, in centimeters or inches, set your gauge, and can be kept for new designs.
- **Sharing** works by link, by code, or by a picture with the design stored inside it.

## Install it as an app

Installing needs the published `https` address (or `localhost`).

- **Android, Windows, ChromeOS, Mac with Chrome or Edge:** press the install button (down arrow) in the top bar.
- **iPhone and iPad:** open the site in Safari, tap Share, then **Add to Home Screen**. The install button shows these steps. The installed app keeps its own designs, so move existing ones over with a share code.

After the first visit the whole app works offline. When you publish a change, people see "A new version is ready" and choose when to update. This relies on the version stamp added by the GitHub Actions workflow. If you deploy from a branch instead, the app loads from the network first and uses the saved copy only when offline.

If you add or rename a file, update the list at the top of `sw.js`. The tests fail if it is out of step.

## Start a design

Press **Designs**, then **Start from scratch** for an empty workspace, or pick a template to change. From empty, drag on a stitch or a shape, or choose in the round, back and forth, or as a square.

## Open codes and keep backups

- **Open a code:** press **Designs** and paste a design code or share link at the top, or paste it anywhere in the app. **Open a file** takes a share picture.
- **Back up:** at the bottom of **Designs**, save every design as one file, or copy them as one backup code.
- **Restore:** open the file or paste the backup code in the same place. Restoring only adds designs. It never replaces the ones you have.

## Import a written pattern

Press **Designs**, then **Import a written pattern**, and choose a PDF or text file or paste the rows. Dropping a file on the app works too. The file is read on your device and never uploaded.

You can also give the address of a web page. If the site doesn't let browsers read it from elsewhere, the page is fetched through [Jina Reader](https://jina.ai/reader/), a free outside service. It sees the address you enter, so only use public pages. Some sites block that too. Copy and paste the rows from those.

The next screen shows each row as written beside how it was read:

- **Read:** understood, and the stitch count adds up.
- **Check:** some of the wording wasn't understood, or the count doesn't match.
- **Approximate:** replaced by a plain row that keeps the stitch count where the pattern gives one.

Pick a size if the pattern has several, untick parts you don't want, and open it as a new design. Rows to check keep their original wording as a note. Parts are placed apart, for you to put together with **Move**.

Charts, photos, scanned pages, locked PDFs and knitting can't be read. Follow the designer's terms: most patterns are for personal use.

## Shorthand

| Type | Meaning |
| --- | --- |
| `5 sc` or `sc 5` | Five single crochet |
| `sc *` | Single crochet to the end of the round |
| `[5 sc, inc] x6` | Work the bracket six times |
| `[5 sc, inc] *` | Work the bracket to the end of the round |
| `bob@B` | A bobble in the second yarn color |

Repeats can sit inside repeats, up to three deep: `[[sc, dc] x2, 2 sc] *`.

Braces after a stitch say where it goes: `fl` or `bl` for one loop, `fp` or `bp` for around the post, `sp` for a chain space, `2down` for two rows below, `behind` to pass behind the rows between, `back2` for two stitches back, and `uses0` to add it without moving on. For example, `dc{fp 2down}`.

## Files

| File | Job |
| --- | --- |
| `js/stitches.js` | Stitch definitions, custom stitches, yarn weights |
| `js/engine.js` | Stitch counts and 3D shape. No browser code |
| `js/pattern.js` | Written pattern and structured data |
| `js/codec.js` | Design model, validation, share codes |
| `js/view3d.js` | three.js stage |
| `js/backdrop.js` | Studio backdrop for the page and pictures |
| `js/colors.js` | Names for yarn colors |
| `js/chart.js` | Symbol charts |
| `js/import.js` | The import and review screens |
| `js/web.js` | Fetches a pattern from a web page |
| `js/pdf.js` | Text out of PDF files |
| `js/reader.js` | Written patterns into rows and parts |
| `js/app.js` | The interface |
| `js/pwa.js`, `sw.js` | Installing, updates and offline use |

## Good to know

The 3D shape, sizes and yarn amounts are calculated estimates. Make a swatch and test a pattern before you publish it.

A design holds up to 24,000 stitches in 3D.

three.js is included under the MIT license (`vendor/THREE-LICENSE.txt`). Gabarito and Figtree are included under the SIL Open Font License (`fonts/OFL.txt`).
