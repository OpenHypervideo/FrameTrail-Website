/*
 * Takes the website's application screenshots from the current FrameTrail code with the data of FrameTrail-Examples.
 *
 *     node dev/screenshots/take.mjs                     # every shot, into images/app/
 *     node dev/screenshots/take.mjs --only login,export # some of them
 *     node dev/screenshots/take.mjs --list              # what there is
 *
 * For each data set a shot uses, a throwaway FrameTrail install is put together in dev/screenshots/.work/<set>/: a copy of FrameTrail's src/ (without its _data) plus the _data of one example. The local web server serves it (PHP, so the whole interface is there: administration, users, creating and importing), the installed Google Chrome opens it headless, and each shot in shots.mjs brings it into its state and takes the picture. Nothing is written into the FrameTrail or the FrameTrail-Examples repository.
 *
 * Options:
 *     --only <id,…>        only these shots
 *     --out <dir>          where the pictures go (default: images/app)
 *     --format <format>    webp (default), png or jpg. At twice the pixels a PNG with a film frame in it weighs several megabytes, a WebP a few hundred kilobytes. A shot can name its own (the link preview picture is a PNG).
 *     --quality <0-100>    of WebP and JPEG pictures (default: 90)
 *     --ref <git ref>      FrameTrail as of a tag or commit (default: its working tree)
 *     --frametrail <dir>   the FrameTrail repository (default: ../frametrail)
 *     --examples <dir>     the FrameTrail-Examples repository (default: ../FrameTrail-Examples)
 *     --base <url>         the address the web server gives dev/screenshots/.work/ (default: https://localhost/FrameTrail/<this folder>/dev/screenshots/.work/)
 *     --headed             show the browser window
 *     --keep               keep .work/ afterwards, to look at an install in a browser
 *
 * Films that an example streams from YouTube, Vimeo or another site are fetched once into dev/screenshots/.cache/ (yt-dlp, curl) and played from the install: an embedded YouTube player shows its own title, play arrow and "More videos" over a paused film, and does not show the frame the film was moved to. Without yt-dlp such a film stays where it is and the script says so.
 */

import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launch, sleep } from './cdp.mjs';
import { HOOK, app } from './app.mjs';
import { SETS, SHOTS, BROKER } from './shots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WORK = path.join(HERE, '.work');
const CACHE = path.join(HERE, '.cache');

const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const option = (name, fallback) => { const at = args.indexOf('--' + name); return (at > -1 && args[at + 1] && !args[at + 1].startsWith('--')) ? args[at + 1] : fallback; };

const FRAMETRAIL = path.resolve(ROOT, option('frametrail', '../frametrail'));
const EXAMPLES = path.resolve(ROOT, option('examples', '../FrameTrail-Examples'));
const OUT = path.resolve(ROOT, option('out', 'images/app'));
const REF = option('ref', null);
const FORMAT = option('format', 'webp');
const QUALITY = Number(option('quality', 90));
if (!['webp', 'png', 'jpg'].includes(FORMAT)) { console.error('--format is webp, png or jpg.'); process.exit(2); }
const BASE =option('base', 'https://localhost/FrameTrail/' + path.basename(ROOT) + '/dev/screenshots/.work/').replace(/\/?$/, '/');

const only = option('only', null);
const wanted = only ? only.split(',').map((id) => id.trim()).filter(Boolean) : null;
const unknown = (wanted || []).filter((id) => !SHOTS.some((shot) => shot.id === id));
if (unknown.length) { console.error('No such shot: ' + unknown.join(', ') + '. See --list.'); process.exit(2); }
const shots = SHOTS.filter((shot) => !wanted || wanted.includes(shot.id));

if (flag('list')) {
    SHOTS.forEach((shot) => console.log(shot.id.padEnd(26) + shot.set.padEnd(11) + shot.shows));
    process.exit(0);
}

for (const [dir, what] of [[path.join(FRAMETRAIL, 'src'), 'FrameTrail (--frametrail)'], [EXAMPLES, 'FrameTrail-Examples (--examples)']]) {
    if (!fs.existsSync(dir)) { console.error('Not found: ' + what + ' at ' + dir); process.exit(2); }
}

const clone = { recursive: true, mode: fs.constants.COPYFILE_FICLONE };

// FrameTrail's src/ without what belongs to the developer's own install: data folders and server extensions tried out there
function copySource(dir) {
    if (REF) {
        const tar = execFileSync('git', ['-C', FRAMETRAIL, 'archive', REF, 'src'], { maxBuffer: 512 * 1024 * 1024 });
        fs.mkdirSync(dir, { recursive: true });
        execFileSync('tar', ['-x', '-C', dir, '--strip-components=1'], { input: tar });
        return;
    }
    const src = path.join(FRAMETRAIL, 'src');
    fs.cpSync(src, dir, Object.assign({
        filter: (file) => {
            const rel = path.relative(src, file);
            if (/^_data([-_][^/]*)?(\/|$)/.test(rel) || path.basename(file) === '.DS_Store') { return false; }
            if (/^_server\/extensions\/.+/.test(rel) && rel !== '_server/extensions/README.md') { return false; }
            return true;
        }
    }, clone));
}

// The film of a hypervideo as a file of the install, when the example streams it from elsewhere
function localFilm(dir, id) {
    const file = path.join(dir, '_data', 'hypervideos', String(id), 'hypervideo.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8')), src = data.clips && data.clips[0] && data.clips[0].src || '';
    const youtube = /youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/.exec(src), vimeo = /vimeo\.com\/(?:video\/)?(\d+)/.exec(src), remote = /^https?:\/\/[^?#]+\.(mp4|webm)(?:[?#].*)?$/i.exec(src);
    if (!youtube && !vimeo && !remote) { return; }
    // A film on YouTube or Vimeo is fetched with yt-dlp: from its page on YouTube, from its embedded player on Vimeo (the page there asks for an account)
    const site = youtube ? { name: 'youtube-' + youtube[1], page: 'https://www.youtube.com/watch?v=' + youtube[1] } : (vimeo ? { name: 'vimeo-' + vimeo[1], page: 'https://player.vimeo.com/video/' + vimeo[1] } : null);
    const cached = path.join(CACHE, site ? site.name + '.mp4' : crypto.createHash('sha1').update(src).digest('hex').slice(0, 12) + '.' + remote[1].toLowerCase());
    if (!fs.existsSync(cached)) {
        fs.mkdirSync(CACHE, { recursive: true });
        // Under another name until it is complete (with the film's own ending: yt-dlp goes by it)
        const part = path.join(CACHE, 'partial-' + path.basename(cached));
        fs.rmSync(part, { force: true });
        try {
            console.log('      fetching the film ' + src + ' (once)');
            if (site) {
                // Picture only, as H.264 so that every Chrome plays it (a film that comes as one file with its sound is taken whole)
                execFileSync('yt-dlp', ['--no-playlist', '--quiet', '--no-warnings', '--no-part', '-f', 'bv[vcodec^=avc1][height<=1080]/b[vcodec^=avc1][height<=1080]/b[height<=1080]', '-o', part, site.page], { stdio: ['ignore', 'ignore', 'pipe'] });
            } else {
                execFileSync('curl', ['--silent', '--show-error', '--fail', '--location', '-o', part, src], { stdio: ['ignore', 'ignore', 'pipe'] });
            }
            fs.renameSync(part, cached);
        } catch (error) {
            fs.rmSync(part, { force: true });
            console.log('      the film stays at ' + src + ': ' + (error.code === 'ENOENT' && /^spawn/.test(error.syscall || '') ? (site ? 'yt-dlp' : 'curl') + ' is not installed' : String(error.stderr || error.message).trim().split('\n').pop()));
            return;
        }
    }
    const name = 'screenshots-film-' + id + path.extname(cached);
    fs.cpSync(cached, path.join(dir, '_data', 'resources', name), clone);
    data.clips[0].src = name;
    fs.writeFileSync(file, JSON.stringify(data, null, 4));
}

function install(name) {
    const set = SETS[name], dir = path.join(WORK, name);
    fs.rmSync(dir, { recursive: true, force: true });
    copySource(dir);
    if (set.example) {
        const example = path.join(EXAMPLES, set.example);
        if (!fs.existsSync(path.join(example, '_data'))) { throw new Error('No example ' + set.example + ' in ' + EXAMPLES); }
        fs.cpSync(path.join(example, '_data'), path.join(dir, '_data'), clone);
        // Client extensions an example's config.json names by a path next to its page
        if (fs.existsSync(path.join(example, 'extensions'))) { fs.cpSync(path.join(example, 'extensions'), path.join(dir, 'extensions'), clone); }
    }
    const json = (file, change) => {
        const full = path.join(dir, file), data = JSON.parse(fs.readFileSync(full, 'utf8'));
        fs.writeFileSync(full, JSON.stringify(change(data) || data, null, 4));
    };
    (set.films || []).forEach((id) => localFilm(dir, id));
    if (set.prepare) { set.prepare({ dir, json }); }
    return { name, dir, url: BASE + name + '/', json, signedIn: false };
}

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
// dev/ is closed to the web (dev/.htaccess). The installs have to be served, so this folder opens itself again; it is never committed.
fs.writeFileSync(path.join(WORK, '.htaccess'), 'Require all granted\n');

// FrameTrail's stub of the pairing broker, for the shots with a paired phone: started once, unless one answers at its address already
let broker = null;
async function startBroker() {
    const answers = () => fetch(BROKER).then(() => true, () => false);
    if (broker || await answers()) { return; }
    broker = spawn(process.execPath, [path.join(FRAMETRAIL, 'scripts', 'pairing-broker.mjs'), '--port', new URL(BROKER).port], { stdio: 'ignore' });
    for (let i = 0; i < 50; i++) {
        if (await answers()) { return; }
        await sleep(100);
    }
    throw new Error('the pairing broker did not start (' + path.join(FRAMETRAIL, 'scripts', 'pairing-broker.mjs') + ')');
}

const browser = await launch({ headed: flag('headed') });
const installs = {}, failed = [], taken = [];

try {
    for (const shot of shots) {
        let page = null;
        const pages = [], others = [];
        try {
            if (SETS[shot.set].broker) { await startBroker(); }
            const inst = installs[shot.set] || (installs[shot.set] = install(shot.set));
            // No edit lock left over from the shot before
            fs.rmSync(path.join(inst.dir, '_data', '.collab'), { recursive: true, force: true });
            // A desktop browser's window, 16:9, unless the shot says otherwise
            const [width, height] = shot.size || [1600, 900];
            page = await browser.page({ width, height, scale: shot.scale || 2, init: [HOOK] });
            pages.push(page);
            const ft = app(page, inst);
            const files = [];
            // snap(): a picture named after the shot; snap(clip, { name }): a part of the page, or a further picture of the same state; { of }: of another page of this shot
            ft.snap = async (clip = null, { name = shot.id, pad = 0, of = page } = {}) => {
                files.push(await of.shot(path.join(OUT, name + '.' + (shot.format || FORMAT)), clip, { pad, quality: QUALITY }));
            };
            // film({ frames, step }): a silent MP4 made frame by frame. step(n) brings the page into the state of frame n (a moment of an animation, a time of the film), then the frame is photographed: nothing depends on how fast the machine is, and a loop closes exactly. clip: the part of the window (its size times the scale must be even numbers). Needs ffmpeg.
            ft.film = async ({ frames, step, fps = 30, clip = null, crf = 18, name = shot.id }) => {
                const folder = fs.mkdtempSync(path.join(WORK, 'frames-')), file = path.join(OUT, name + '.mp4');
                let size = null;
                for (let n = 0; n < frames; n++) {
                    await step(n);
                    size = await page.shot(path.join(folder, String(n).padStart(5, '0') + '.png'), clip);
                }
                try {
                    fs.mkdirSync(OUT, { recursive: true });
                    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(folder, '%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', String(crf), '-movflags', '+faststart', file], { stdio: ['ignore', 'ignore', 'pipe'] });
                } catch (error) {
                    throw Object.assign(new Error(error.code === 'ENOENT' ? 'ffmpeg is not installed' : String(error.stderr || error.message).trim()), { skipped: error.code === 'ENOENT' });
                }
                files.push({ file, width: size.width, height: size.height });
            };
            // A further page beside the shot's own, such as a paired phone
            ft.page = async (options) => {
                const further = await browser.page(Object.assign({ init: [HOOK] }, options));
                pages.push(further);
                return further;
            };
            // Another person at the same install, signed in: as(account) gives what a shot gets as ft, for that person's page (its .page). They get a browser of their own, so cookies of their own: FrameTrail's session cookie is one per host and data folder, and a second sign-in in this browser would turn the shot's own page into that account. Each page is then the front tab of its browser, which FrameTrail needs: a hidden page stops asking the server who else is there.
            ft.as = async (account, options) => {
                const other = await launch({ headed: flag('headed') });
                others.push(other);
                const further = await other.page(Object.assign({ width, height, scale: shot.scale || 2, init: [HOOK] }, options));
                pages.push(further);
                const their = app(further, inst);
                await their.login(account);
                for (const open of [page, further]) {
                    if (await open.evaluate('document.hidden')) { throw new Error('a page of this shot is hidden to its browser: FrameTrail would not ask the server for the others'); }
                }
                return their;
            };
            if (SETS[shot.set].example) {
                if (shot.signedOut && inst.signedIn) { await ft.logout(); inst.signedIn = false; }
                if (!shot.signedOut && !inst.signedIn) { await ft.login(); inst.signedIn = true; }
            }
            await shot.run(ft, page);
            if (!files.length) { throw new Error('the shot took no picture'); }
            files.forEach(({ file, width, height }) => {
                taken.push(file);
                console.log('ok    ' + path.relative(ROOT, file).padEnd(46) + (width + ' × ' + height).padEnd(14) + Math.round(fs.statSync(file).size / 1024) + ' KB');
            });
        } catch (error) {
            // A tool the shot needs is not there: said, and not a failure of the run
            if (error.skipped) { console.log('skip  ' + shot.id + ': ' + error.message); continue; }
            failed.push(shot.id);
            console.log('FAIL  ' + shot.id + ': ' + error.message.split('\n')[0]);
            if (page && page.errors.length) { console.log('      page errors: ' + page.errors.slice(0, 3).join(' | ').slice(0, 400)); }
            // What the page looked like when the shot gave up (and the pages of the others, numbered)
            if (flag('keep')) { for (const [n, open] of pages.entries()) { await open.shot(path.join(WORK, 'failed-' + shot.id + (n ? '-' + (n + 1) : '') + '.png')).catch(() => {}); } }
        } finally {
            for (const open of pages) { await open.close(); }
            for (const other of others) { await other.close(); }
        }
    }
} finally {
    await browser.close();
    if (broker) { broker.kill(); }
    if (!flag('keep')) { fs.rmSync(WORK, { recursive: true, force: true }); }
}

console.log('\n' + taken.length + ' pictures in ' + path.relative(ROOT, OUT) + '/' + (failed.length ? ', ' + failed.length + ' shots failed: ' + failed.join(', ') : ''));
process.exit(failed.length ? 1 : 0);
