# Exploded View

Take a photo of anything. See it come apart in 3D, part by part, with every piece named and explained.

**[Open it](https://abhinavt27.github.io/exploded-view/)** · works on phones and computers

![A mechanical watch pulled apart into its 53 parts](docs/watch.webp)

## What you can do

- **Photograph an object.** Claude Opus 5.6 names it, works out what is inside, and the page builds every part in 3D. The model takes the place of the object in your photo, then flies apart. This uses your own Anthropic API key.
- **Open the five examples.** No key needed. Drag to turn, pull the slider to take them apart, click a part to read what it does.
- **Watch the watch run.** It ticks while it is in pieces. Slow it down to see the escape wheel let go of one tooth at a time.
- **Share what you made.** A link holds the parts list. It never holds the photo or your key.

![Four photos, the models built from them, and the same models pulled apart](docs/photos.webp)

## How a photo becomes parts

1. The photo goes from your browser straight to the Claude API. Opus 5.6 answers with a parts list in plain numbers: shapes, sizes, positions, materials, which way each part comes out, and what it does. It never sends code, and the answer has to fit a [fixed format](src/photo/spec.js).
2. Parts show up on screen while the answer is still being written.
3. The page turns the numbers into solids. Boxes and round parts are drawn exactly. Anything with holes and curves goes through a distance field and [dual contouring](src/lib/field.js), which keeps sharp edges sharp.
4. [Repairs](src/photo/repair.js) follow. Parts that float are moved until they touch. Where two parts run into each other, room is cut for one of them. A closed case with parts inside is split in two.
5. The way apart is planned, then tried at seven moments to catch parts that would hit each other.
6. Opus 5.6 gets a picture of the result next to your photo and corrects what looks wrong.

## What to believe

The outside comes from the photo. The inside is an informed guess, based on how things like it are normally made. Every part says which of the two it is and how sure Opus 5.6 was. Don't use it to repair anything that could hurt you.

## Your photo and your key

There is no server behind the page. The photo and the key go to `api.anthropic.com` and nowhere else, and the page's security policy blocks every other address. The key is forgotten when you close the tab unless you tick the box to keep it in your browser. Opus 5.6 needs 30-day data retention, so Anthropic keeps the photo for up to that long.

## The examples

**The watch** was modelled in code, with 39 kinds of part. The gears are counted to keep real time (80/10 × 75/10 = 60 between the minute and seconds wheels, and 18,000 beats an hour). The escapement is not a drawn animation: the page [works out](src/objects/escapement.js) where the teeth and the ruby pallets touch and lets that decide how far the wheel turns. Some things are simplified: screws have no threads, the mainspring does not unwind, and there is no mechanism for setting the hands.

**The other four** came from public domain photos. Claude wrote their parts lists while this project was being built, following the same instructions that a visitor's photo gets, and the page builds them with the same code.

## What has been tested

- `npm test` runs 29 checks: shapes and volumes, sealed surfaces, repairs, coming apart without collisions, the watch's gearing and escapement, and the request to Claude with its error messages.
- The whole photo journey was run against a stand-in for the Claude API. It has **not** been run with a real key yet.
- The pictures above come from the project's own renderer.

A browser without WebGL 2 shows ready-made pictures of the examples instead of live 3D.

## Run it yourself

There is no build step.

```sh
npm start      # http://localhost:8080
```

For the tests and the picture tools, run `npm install` first, then:

```sh
npm test
npm run render -- watch --e 0,0.5,1
npm run render -- examples/stapler.json --e 1
```

## Credits

- Photos, all CC0 on Wikimedia Commons: [coffee maker](https://commons.wikimedia.org/wiki/File:Moka_Pot_(55013301353).jpg) by ajay_suresh, [stapler](https://commons.wikimedia.org/wiki/File:A_green_stapler.jpg) by Jiafei Slay Queen, [flashlight](https://commons.wikimedia.org/wiki/File:Linear_induction_flashlight.jpg) by Chetvorno (brand name painted out), [mouse](https://commons.wikimedia.org/wiki/File:Generic_computer_mouse_with_scrollwheel.jpg) by Peter Astbury.
- How the watch works: Wikipedia on the [lever escapement](https://en.wikipedia.org/wiki/Lever_escapement) and the [wheel train](https://en.wikipedia.org/wiki/Wheel_train), and Theodore Playtner's [An Analysis of the Lever Escapement](https://www.gutenberg.org/ebooks/21978).
- [three.js](https://threejs.org) (MIT), the [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) (Apache 2.0) and the typeface [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL). Licences are in [`vendor`](vendor).

Code: [MIT](LICENSE).
