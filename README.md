# Exploded View

Take a photo of anything. See it come apart in 3D, part by part, with every piece named and explained.

It runs on your own computer. The five examples need nothing else. Your own photos need an Anthropic API key, which stays in a file on your computer.

![A mechanical watch pulled apart into its 53 parts](docs/watch.webp)

## Set it up

You need [Node.js](https://nodejs.org) 20.12 or newer. The commands go in a terminal.

1. **Download it.**

   ```sh
   git clone https://github.com/AbhinavT27/exploded-view
   cd exploded-view
   ```

   No git? Press **Code**, then **Download ZIP** on GitHub, unpack it, and open a terminal in that folder.

2. **Install the one library it needs.**

   ```sh
   npm install
   ```

3. **Get an Anthropic API key.** Sign in to the [Claude Console](https://platform.claude.com/settings/keys), create a key and copy it. Photos are billed to your own Anthropic account, so the account needs some credit.

4. **Make your key file.** Copy the placeholder file `.env.example` to a new file called `.env`.

   Mac or Linux:

   ```sh
   cp .env.example .env
   ```

   Windows:

   ```sh
   copy .env.example .env
   ```

5. **Put your key in `.env`.** Open the file in any text editor, replace `your-api-key-here` with your key, and save.

   ```
   ANTHROPIC_API_KEY=your-api-key-here
   ```

6. **Start it.**

   ```sh
   npm start
   ```

   Open the address it prints, normally http://localhost:8080. Press Ctrl+C in the terminal to stop.

**Never share, upload or commit `.env`.** Git already ignores it. If a key ever gets out, delete it in the Claude Console and make a new one.

Only here for the examples? Skip steps 3 to 5.

## What you can do

- **Photograph an object.** Press **Take a photo** or **Choose a picture**. Claude Opus 5.6 names it, works out what is inside, and the page builds every part in 3D. The model takes the place of the object in your photo, then flies apart.
- **Open the five examples.** No key needed. Drag to turn, pull the slider to take them apart, click a part to read what it does.
- **Watch the watch run.** It ticks while it is in pieces. Slow it down to see the escape wheel let go of one tooth at a time.
- **Keep what you made.** **Save as a file** writes the parts list to a `.json` file. **Choose a picture** opens it again, with no key. It never holds your photo or your key.

![Four photos, the models built from them, and the same models pulled apart](docs/photos.webp)

## How a photo becomes parts

1. A small [local server](server/opus.mjs) sends the photo to the Claude API. Opus 5.6 answers with a parts list in plain numbers: shapes, sizes, positions, materials, which way each part comes out, and what it does. It never sends code, and the answer has to fit a [fixed format](src/photo/spec.js).
2. Parts show up on screen while the answer is still being written.
3. The page turns the numbers into solids. Boxes and round parts are drawn exactly. Anything with holes and curves goes through a distance field and [dual contouring](src/lib/field.js), which keeps sharp edges sharp.
4. [Repairs](src/photo/repair.js) follow. Parts that float are moved until they touch. Where two parts run into each other, room is cut for one of them. A closed case with parts inside is split in two.
5. The way apart is planned, then tried at seven moments to catch parts that would hit each other.
6. Opus 5.6 gets a picture of the result next to your photo and corrects what looks wrong.

## What to believe

The outside comes from the photo. The inside is an informed guess, based on how things like it are normally made. Every part says which of the two it is and how sure Opus 5.6 was. Don't use it to repair anything that could hurt you.

## Your photo and your key

- Only the [local server](server/opus.mjs) reads the key. It never reaches the page, the terminal or an error message, and a test checks that.
- The photo and the key go from your computer to `api.anthropic.com` and nowhere else.
- The server listens on your computer only and turns away requests from other websites. The page's security policy lets it talk to nothing but that server.
- Opus 5.6 needs 30-day data retention, so Anthropic keeps the photo for up to that long.

## The examples

**The watch** was modelled in code, with 39 kinds of part. The gears are counted to keep real time (80/10 × 75/10 = 60 between the minute and seconds wheels, and 18,000 beats an hour). The escapement is not a drawn animation: the page [works out](src/objects/escapement.js) where the teeth and the ruby pallets touch and lets that decide how far the wheel turns. Some things are simplified: screws have no threads, the mainspring does not unwind, and there is no mechanism for setting the hands.

**The other four** came from public domain photos. Claude wrote their parts lists while this project was being built, following the same instructions that a visitor's photo gets, and the page builds them with the same code.

## What has been tested

- `npm test` runs 43 checks: shapes and volumes, sealed surfaces, repairs, coming apart without collisions, the watch's gearing and escapement, the local server, how the key is kept, and the request to Claude with its error messages.
- The whole photo journey was run against a stand-in for the Claude API. It has **not** been run with a real key yet.
- It was tested on Linux. It should work the same on a Mac or Windows, but nobody has checked yet.
- The pictures above come from the project's own renderer.

A browser without WebGL 2 shows ready-made pictures of the examples instead of live 3D.

## Working on it

There is no build step. After `npm install`:

```sh
npm test
```

The picture tools have their own libraries, so that using the project stays light:

```sh
cd tools && npm install && cd ..
node tools/render.mjs watch --e 0,0.5,1
node tools/render.mjs examples/stapler.json --e 1
```

## Credits

- Photos, all CC0 on Wikimedia Commons: [coffee maker](https://commons.wikimedia.org/wiki/File:Moka_Pot_(55013301353).jpg) by ajay_suresh, [stapler](https://commons.wikimedia.org/wiki/File:A_green_stapler.jpg) by Jiafei Slay Queen, [flashlight](https://commons.wikimedia.org/wiki/File:Linear_induction_flashlight.jpg) by Chetvorno (brand name painted out), [mouse](https://commons.wikimedia.org/wiki/File:Generic_computer_mouse_with_scrollwheel.jpg) by Peter Astbury.
- How the watch works: Wikipedia on the [lever escapement](https://en.wikipedia.org/wiki/Lever_escapement) and the [wheel train](https://en.wikipedia.org/wiki/Wheel_train), and Theodore Playtner's [An Analysis of the Lever Escapement](https://www.gutenberg.org/ebooks/21978).
- [three.js](https://threejs.org) (MIT), the [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) (Apache 2.0) and the typeface [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL). The SDK comes from npm. The licences of the other two are in [`vendor`](vendor).

Code: [MIT](LICENSE).
