/*
 * The data sets and the shots. A data set is one example of FrameTrail-Examples, installed as a FrameTrail of its own; a shot brings that install into a state and takes its picture(s) with ft.snap().
 *
 * A data set: { example, films, prepare, broker }. example: the folder in FrameTrail-Examples (null: an install without data, for the setup wizard). films: the hypervideos whose film is fetched once and played from the install (see take.mjs). prepare({ dir, json }): changes to the copy before it is served. broker: true starts FrameTrail's stub of the pairing broker for it.
 *
 * A shot: { id, set, shows, run(ft, page) } and, where needed, size: [width, height], scale (default 2: twice the pixels), format (default: the run's), signedOut: true (default: signed in with the example's demo account). ft.snap() names the picture after the shot; ft.snap(clip, { name, pad, of }) takes a part of the page (a selector or a rectangle), a further picture, or one of another page opened with ft.page(). ft.as(account) signs another person in at the same install, in a browser of their own, and gives the ft of their page.
 *
 * The window is 1600 × 900, a desktop browser's 16:9, and every picture of the whole window keeps it. A shot sets another size only where the picture is a part of the page (a dialog, a panel, the wizard's card) that needs the room, or where the picture has a given format (the link preview, frametrail-ui).
 */

import fs from 'node:fs';
import path from 'node:path';

import { sleep } from './cdp.mjs';
import { DEMO } from './app.mjs';

// A few more people for the list of users (they cannot sign in: no password). Profile pictures and API tokens stay off, so that My Settings shows what every instance has.
function people({ json }) {
    json('_data/users.json', (users) => {
        [['Ada Okafor', 'ada@example.org', 'admin', 1, '8a5a9e'], ['Jonas Weber', 'jonas@example.org', 'user', 1, '4f8a6b'], ['Mei Tanaka', 'mei@example.org', 'user', 1, 'b5763a'], ['Luis Ferreira', 'luis@example.org', 'user', 0, '597081']].forEach(([name, mail, role, active, color]) => {
            const id = String(++users['user-increment']);
            users.user[id] = { name, mail, registrationDate: 1790000000 + Number(id) * 86400, passwd: '', role, active, lastLogin: 1795000000 + Number(id) * 3600, color };
        });
    });
}

// The two of the team who sign in beside the demo account, with its password (see team())
const ADA = { mail: 'ada@example.org', passwd: DEMO.passwd }, JONAS = { mail: 'jonas@example.org', passwd: DEMO.passwd };

// A team at one install: the people of people(), of whom Ada (an admin) and Jonas can sign in, with annotations of their own, taken from the demo account's twenty, so that My Annotations shows other people's timelines (two of them: a third is below the edge of the panel, which scrolls). The demo account stays the admin who made the hypervideo.
function team({ dir, json }) {
    people({ json });
    json('_data/users.json', (users) => { users.user['2'].passwd = users.user['3'].passwd = users.user['1'].passwd; });
    const folder = path.join(dir, '_data', 'hypervideos', '1', 'annotations'), all = JSON.parse(fs.readFileSync(path.join(folder, '1.json'), 'utf8')), given = new Set();
    // Whose they become, by their place in the demo account's file: spread over the film, so that every timeline has bars along it
    const theirs = { 2: ['Ada Okafor', [1, 4, 6, 13, 18]], 3: ['Jonas Weber', [3, 8, 12, 17, 19]] };
    json('_data/hypervideos/1/annotations/_index.json', (index) => {
        for (const [id, [name, places]] of Object.entries(theirs)) {
            places.forEach((place) => { all[place].creator = { nickname: name, type: 'Person', id }; given.add(place); });
            fs.writeFileSync(path.join(folder, id + '.json'), JSON.stringify(places.map((place) => all[place]), null, 4));
            index.annotationfiles[id] = Object.assign({}, index.annotationfiles['1'], { name, description: name + '\'s annotations', owner: name, ownerId: Number(id) });
        }
    });
    fs.writeFileSync(path.join(folder, '1.json'), JSON.stringify(all.filter((annotation, place) => !given.has(place)), null, 4));
}

// Where FrameTrail's stub of the pairing broker listens (scripts/pairing-broker.mjs). The example names the public broker; the shots pair through this one.
export const BROKER = 'http://localhost:8787/';

function pairing({ json }) {
    json('_data/config.json', (config) => { config.pairingBrokerURL = BROKER; config.pairingButtonVisible = true; });
}

// The same example in another of the instance's themes
const theme = (name) => ({ json }) => json('_data/config.json', (config) => { config.theme = name; });

// What the pictures of the pairing dialog show in its link: the page for phones on a made-up server (the local address would name this repository's folders) and the public broker the example names instead of the local stub. The phone opens the real link.
const SHOWN_COMPANION = 'https://example.org/companion.html';
const SHOWN_BROKER = 'https://pair.linked.video/';

// The dialog's link and the QR code drawn from it, both with the addresses above. FrameTrail draws them again only when the link changes.
function showPairingLink(page, link) {
    const shown = SHOWN_COMPANION + link.slice(link.indexOf('#')).replace(/([#&]b=)[^&]*/, '$1' + encodeURIComponent(SHOWN_BROKER));
    return page.evaluate(`(function(){
        var text = ${JSON.stringify(shown)}, qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM), border = 4, size = qr.size + border * 2, path = '';
        for (var y = 0; y < qr.size; y++) { for (var x = 0; x < qr.size; x++) { if (qr.getModule(x, y)) { path += 'M' + x + ' ' + y + 'h1v1h-1z'; } } }
        document.querySelector('.pairingDialog .pairingCode').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + (-border) + ' ' + (-border) + ' ' + size + ' ' + size + '" shape-rendering="crispEdges" role="img" aria-label="QR code">'
            + '<rect x="' + (-border) + '" y="' + (-border) + '" width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
        document.querySelector('.pairingDialog .pairingLink').value = text;
        return true;
    })()`);
}

// The hotspot of the home page's loop: a circle that pulses and blinks, on the film while it stands at 01:10. It is not part of the example. Place, size, line and colour are those measured in the loop of March (images/frametrail-ui.mp4): its centre at 61.25 % and 59.01 % of the film, 12.68 % of the film's width across, a line of 5 to 6 pixels in the colour of the example's own hotspots. Pulse and blink are FrameTrail's: since v1.5.7 a thin ring that leaves the circle, spreads 12 pixels and fades, and the circle's area that fades to the hover tint and back, both every 1.8 seconds.
function pulsingHotspot({ json }) {
    json('_data/hypervideos/1/hypervideo.json', (hypervideo) => {
        hypervideo.contents.push({
            '@context': ['http://www.w3.org/ns/anno.jsonld', 'https://frametrail.org/ns/context.jsonld'],
            creator: { nickname: 'demo', type: 'Person', id: '1' },
            created: '2026-11-27T12:00:00.000Z',
            type: 'Annotation',
            'frametrail:type': 'Overlay',
            'frametrail:tags': [],
            target: {
                type: 'Video',
                source: hypervideo.clips[0].src,
                // A circle on a 16:9 film: 12.68 % of the width is 22.54 % of the height
                selector: { conformsTo: 'http://www.w3.org/TR/media-frags/', type: 'FragmentSelector', value: 't=69.6,70.6&xywh=percent:54.91,47.74,12.68,22.54' }
            },
            body: {
                type: 'TextualBody', 'frametrail:type': 'hotspot', format: 'text/html', 'frametrail:name': 'Hotspot / Link',
                'frametrail:thumb': null, 'frametrail:licenseType': null, 'frametrail:licenseAttribution': null,
                'frametrail:attributes': { shape: 'circle', color: '#d2d8e1', borderWidth: 4.6, pulse: true, blink: true, action: '', actionTarget: '' }
            }
        });
    });
}

export const SETS = {
    dna:       { example: 'zoom-in-on-dna', films: [1], prepare: people },
    dnaui:     { example: 'zoom-in-on-dna', films: [1], prepare: pulsingHotspot },
    team:      { example: 'zoom-in-on-dna', films: [1], prepare: team },
    molecule:  { example: 'follow-the-molecule', films: [1] },
    picture:   { example: 'explore-the-picture' },
    boat:      { example: 'fold-along' },
    planets:   { example: 'solar-system-quiz', films: [1] },
    fieldtrip: { example: 'field-trip' },
    atlas:     { example: 'a-map-as-the-story' },
    dnaquiz:   { example: 'dna-quiz', films: [1], prepare: pairing, broker: true },
    dnatheme:  { example: 'zoom-in-on-dna', films: [1], prepare: theme('starship') },
    room:      { example: 'solar-system-quiz', films: [1], prepare: pairing, broker: true },
    weather:   { example: 'weather-in-objects' },
    film:      { example: 'film-analysis', films: [1] },
    parliament: { example: 'parliament' },
    layers:    { example: 'layers-of-a-painting' },
    beirut:    { example: 'how-we-know-beirut', films: [1] },
    fleet:     { example: 'tracking-the-ghost-fleet', films: [1] },
    buk:       { example: 'two-trails-mh17', films: [1] },
    companion: { example: 'companion-screen', films: [1], prepare: pairing, broker: true },
    forks:     { example: 'the-room-decides' },
    forecast:  { example: 'weather-where-you-are' },
    hirmeos:   { example: 'hirmeos' },
    trump:     { example: 'trump-un-debate' },
    slavin:    { example: 'slavin' },
    science:   { example: 'inside-science' },
    empty:     { example: null }
};

const DIALOG = 'dialog[open]';

// The pin of Field Trip's map the mouse rests on in the overview-map picture (see there)
const OTHER_PIN = 6;

// The dialog on top, when one was opened from another
const topDialog = (page) => page.evaluate(`(function(){
    var all = document.querySelectorAll('dialog[open]'), box = all.length ? all[all.length - 1].getBoundingClientRect() : null;
    return box ? { x: box.left, y: box.top, width: box.width, height: box.height } : null;
})()`);

// A click by script, for controls that only show while the mouse is over their surroundings
const press = (page, selector) => page.evaluate(`(function(){ var el = document.querySelector(${JSON.stringify(selector)}); if (!el) { throw new Error('not there: ' + ${JSON.stringify(selector)}); } el.click(); return true; })()`);

// The notices beside the sidebar's buttons in the video view (the overview has a box of its own, which comes first in the page)
const NOTICE = '.sidebar [data-viewmode="video"] .collaborationInfo';

// The rectangle around several elements
const around = (page, selectors) => page.evaluate(`(function(){
    var boxes = ${JSON.stringify(selectors)}.map(function(selector){ var el = document.querySelector(selector); if (!el) { throw new Error('not there: ' + selector); } return el.getBoundingClientRect(); });
    var left = Math.min.apply(null, boxes.map(function(box){ return box.left; })), top = Math.min.apply(null, boxes.map(function(box){ return box.top; }));
    return { x: left, y: top, width: Math.max.apply(null, boxes.map(function(box){ return box.right; })) - left, height: Math.max.apply(null, boxes.map(function(box){ return box.bottom; })) - top };
})()`);

const view = (type, contentSize, more) => Object.assign({ type, contentSize }, more || {});

// The editor's panel (the gallery, the properties of what is selected) in full. In a window of normal height it scrolls, so the window is made high for this picture, and the picture is the panel alone, down to the last thing in it. part: { from, to }, two selectors inside the panel, takes the panel's width from just above the first element to just above the second instead.
async function wholePanel(ft, page, name, part = null) {
    await page.viewport(page.width, 2000);
    await sleep(800);
    await ft.calm();
    const clip = await page.evaluate(`(function(){
        var panel = document.querySelector('.infoAreaRight .infoAreaRightTabContent.active'), box = panel.getBoundingClientRect(), bottom = box.top, part = ${JSON.stringify(part)};
        if (part) {
            var edge = function(selector){
                var el = panel.querySelector(selector);
                if (!el) { throw new Error('not in the panel: ' + selector); }
                return el.getBoundingClientRect().top;
            };
            var top = edge(part.from) - 10, end = edge(part.to) - 8;
            return { x: box.left, y: top, width: box.width, height: end - top };
        }
        panel.querySelectorAll('*').forEach(function(el){
            if (el.children.length && !/^(INPUT|SELECT|TEXTAREA|BUTTON|LABEL)$/.test(el.tagName)) { return; }
            var rect = el.getBoundingClientRect();
            if (rect.width && rect.height && rect.bottom <= box.bottom + 1 && rect.bottom > bottom) { bottom = rect.bottom; }
        });
        return { x: box.left, y: box.top, width: box.width, height: Math.min(box.height, bottom - box.top + 16) };
    })()`);
    await ft.snap(clip, { name });
    await page.viewport(page.width, 900);
    await sleep(500);
}

export const SHOTS = [

    // ---------------------------------------------------------------- the player and the overview

    {
        id: 'player', set: 'dna', shows: 'The player: chapter steps, annotations, a text beside the video',
        async run(ft) {
            await ft.player(1, { time: 71, started: false });
            await ft.snap();
        }
    },

    {
        // The home page's picture sits beside a text and is as high as the text with its buttons, so it is taller than 16:9: a window of 16:10 shows the whole player in that box without cutting its sides
        id: 'player-home', set: 'dna', size: [1600, 1000], shows: 'The player in a window of 16:10, for the home page (the player, with the start button)',
        async run(ft) {
            await ft.player(1, { time: 71, started: false });
            await ft.snap();
        }
    },

    {
        // The window is as wide as the player picture's, so the layout is the same; at 0.75 times the pixels it comes out at 1200 × 630
        id: 'og', set: 'dna', size: [1600, 840], scale: 0.75, format: 'png', shows: 'The player again, 1200 × 630, for link previews (og:image)',
        async run(ft) {
            await ft.player(1, { time: 71, started: false });
            await ft.snap();
        }
    },

    {
        // The two pictures of the editor that the site has had since March, taken again as they are.
        // frametrail-ui.png: the editor in Preview at 01:11, in a window of 1600 × 996.
        // frametrail-ui.mp4: the loop on the home page, 1920 × 1080, 1.8 seconds. The same view at 01:10 without its title bar, in a window 1600 wide at 1.2 times the pixels (so the text is as large as in the loop of March), where a hotspot pulses and blinks on the standing film. The loop is as long as one pulse (PULSE, the duration of FrameTrail's hotspotPulseSpread, hotspotPulseFade and hotspotBlink animations), so it has no seam.
        id: 'frametrail-ui', set: 'dnaui', size: [1600, 996], scale: 1, format: 'png', shows: 'frametrail-ui.png and frametrail-ui.mp4: the editor in Preview, and the loop of it with a hotspot that pulses and blinks',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await ft.snap();
            // The window as high as it takes for the film to fill the width between the areas beside it, as it does in the loop of March: in a high window the film is as wide as it gets, and what its row is higher than the film is taken off again
            const bar = await page.rect('.titlebar');
            await page.viewport(1600, 1200, 1.2);
            await sleep(700);
            const film = await page.rect('.hypervideo video'), row = await page.rect('.areaLeftContainer');
            await page.viewport(1600, Math.round(1200 - (row.height - film.height)), 1.2);
            await ft.seek(70);
            await page.waitForSelector('.hotspot-pulse');
            await ft.calm();
            const PULSE = 1800, fps = 30, frames = PULSE / 1000 * fps;
            const names = await page.evaluate(`document.getAnimations().map(function(animation){ return animation.animationName || ''; })`);
            if (!names.some((name) => /^hotspotPulse/.test(name))) { throw new Error('the hotspot has no pulse animation (hotspotPulse…): FrameTrail renamed it'); }
            if (!names.includes('hotspotBlink')) { throw new Error('the hotspot has no blink animation (hotspotBlink): FrameTrail renamed it'); }
            await ft.film({
                frames, fps, clip: { x: 0, y: bar.height, width: 1600, height: 900 },
                // Pulse and blink stand still and are put where they are at each frame's time
                step: (n) => page.evaluate(`(function(){
                    document.getAnimations().forEach(function(animation){
                        if (/^hotspot(Pulse|Blink)/.test(animation.animationName || '')) { animation.pause(); animation.currentTime = (${n} * 1000 / ${fps}) % ${PULSE}; }
                    });
                    return new Promise(function(resolve){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ resolve(true); }); }); });
                })()`)
            });
        }
    },

    {
        id: 'player-overlays', set: 'molecule', shows: 'The player with overlays on the film: a freeform hotspot and labels; chapters as steps, a list of annotations',
        async run(ft) {
            await ft.player(1, { time: 120 });
            await ft.snap();
        }
    },

    {
        id: 'player-ring', set: 'picture', shows: 'The player with annotations as a ring around the video',
        async run(ft) {
            await ft.player(1, { time: 14.6 });
            await ft.snap();
        }
    },

    {
        id: 'player-areas', set: 'dna', shows: 'The layout areas panel of the player controls, where viewers open and close areas',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await page.click('.layoutAreasButton');
            await page.waitForSelector('.layoutAreasPanel.active');
            await sleep(600);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'player-chapters', set: 'dna', shows: 'The chapter menu of the player controls',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await page.click('.chapterButton');
            await page.waitForSelector('.chapterSelectContainer.active');
            await sleep(600);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'overview-grid', set: 'molecule', shows: 'The overview as a grid',
        async run(ft) {
            await ft.overview();
            await ft.snap();
        }
    },

    {
        id: 'overview-edit', set: 'molecule', shows: 'The overview in the editor: Create Hypervideo, Import and Export in the sidebar',
        async run(ft) {
            await ft.overview();
            await ft.edit();
            await ft.snap();
        }
    },

    {
        id: 'overview-map', set: 'fieldtrip', shows: 'The overview as a map, the preview of one pin open',
        async run(ft, page) {
            await ft.overview();
            await page.waitForSelector('.overviewMapMarker');
            await sleep(1200);
            await page.click('.overviewMapMarker', { nth: 5 });
            await page.waitForSelector('.overviewMapPopup');
            await sleep(900);
            // The mouse on another pin: the picture shows one pin's preview open and what a pin looks like under the mouse (its ring and its name). Left on the clicked pin, its ring would show behind the preview.
            const pin = await page.rect('.overviewMapMarker', OTHER_PIN);
            await page.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
            await sleep(900);
            await ft.snap();
        }
    },

    {
        id: 'overview-map-edit', set: 'atlas', shows: 'Edit map: the pins and the map settings',
        async run(ft, page) {
            await ft.overview();
            await ft.edit();
            // Arranging the map is a state of the map, not one of the editor's modes
            await page.click('.sidebar .overviewMapEditButton');
            await page.waitForSelector('.sidebar .overviewMapEditButton.active');
            await sleep(900);
            await ft.calm();
            await ft.snap();
            await page.click('.overviewMapSettingsButton');
            await ft.dialog();
            await ft.snap(DIALOG, { name: 'overview-map-settings', pad: 20 });
            await page.click(DIALOG + ' a[href^="#"]', { nth: 1 });
            await sleep(700);
            await ft.calm();
            await ft.snap(DIALOG, { name: 'overview-map-settings-pins', pad: 20 });
        }
    },

    // ---------------------------------------------------------------- the editor

    {
        id: 'edit-modes', set: 'dna', shows: 'The editor in Preview (edit-modes), and the button of each edit mode (edit-mode-preview, -layout, -overlays, -chapters, -transcripts, -annotations)',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await ft.snap();
            // Each button while its mode is the active one, so that the six look alike
            for (const mode of ['preview', 'layout', 'overlays', 'chapters', 'transcripts', 'annotations']) {
                await ft.edit(mode);
                await ft.snap('.sidebar .editMode[data-editmode="' + mode + '"]', { name: 'edit-mode-' + mode });
            }
        }
    },

    {
        id: 'edit-overlays', set: 'picture', shows: 'Overlays: the Custom Overlay gallery and the overlay timeline',
        async run(ft) {
            await ft.player(1, { time: 14.6 });
            await ft.edit('overlays');
            await ft.snap();
        }
    },

    {
        id: 'edit-overlay-gallery', set: 'picture', shows: 'Every tile of the Custom Overlay gallery',
        async run(ft, page) {
            await ft.player(1, { time: 14.6 });
            await ft.edit('overlays');
            await wholePanel(ft, page, 'edit-overlay-gallery');
        }
    },

    {
        id: 'edit-overlay-text', set: 'picture', shows: 'A selected text overlay: the editor with its options (edit-overlay-text) and with its Animation tab (edit-overlay-animation), and both panels in full (…-panel)',
        async run(ft, page) {
            await ft.player(1, { time: 14.6 });
            await ft.edit('overlays');
            await ft.selectOverlay('text', 14.6);
            await ft.snap();
            await page.click('a[href="#OverlayAnimation"]');
            await sleep(900);
            await ft.calm();
            await ft.snap(null, { name: 'edit-overlay-animation' });
            await wholePanel(ft, page, 'edit-overlay-animation-panel');
            await page.click('a[href="#OverlayOptions"]');
            await sleep(900);
            await wholePanel(ft, page, 'edit-overlay-text-panel');
        }
    },

    {
        id: 'edit-overlay-hotspot', set: 'molecule', shows: 'A selected freeform hotspot: the editor (edit-overlay-hotspot) and its settings in full (edit-overlay-hotspot-panel)',
        async run(ft, page) {
            await ft.player(1, { time: 120 });
            await ft.edit('overlays');
            await ft.selectOverlay('hotspot', 120);
            await ft.snap();
            await wholePanel(ft, page, 'edit-overlay-hotspot-panel');
        }
    },

    {
        id: 'edit-overlay-quiz', set: 'planets', shows: 'A selected quiz overlay: the editor (edit-overlay-quiz) and the question, its answers and what follows each in full (edit-overlay-quiz-panel)',
        async run(ft, page) {
            await ft.player(1, { time: 49.05 });
            await ft.edit('overlays');
            await ft.selectOverlay('quiz', 49.05);
            await ft.snap();
            await wholePanel(ft, page, 'edit-overlay-quiz-panel');
        }
    },

    {
        id: 'edit-annotations', set: 'dna', shows: 'My Annotations: the list of annotations and the annotation timeline (edit-annotations), and the Add tab with the resources to choose from (edit-annotations-add)',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit('annotations');
            await ft.snap();
            await ft.infoTab('add');
            await ft.snap(null, { name: 'edit-annotations-add' });
        }
    },

    {
        id: 'edit-annotation', set: 'dna', shows: 'A selected annotation: its times, its tags and where it is displayed',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit('annotations');
            await ft.selectAnnotation(71);
            await ft.snap();
        }
    },

    {
        id: 'edit-layout', set: 'dna', shows: 'The Layout Editor',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit('layout');
            await ft.snap();
        }
    },

    {
        id: 'edit-layout-view', set: 'dna', shows: 'The settings of an Annotations view: type and size (edit-layout-view), and what it shows and when (edit-layout-view-2)',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit('layout');
            await press(page, '.layoutEditor .layoutArea[data-area="areaBottom"] .editContentView');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
            await ft.scrollDialog();
            await ft.snap(DIALOG, { name: 'edit-layout-view-2', pad: 20 });
        }
    },

    {
        // A wide window, so that the phone beside the areas leaves the video its shape
        id: 'edit-layout-phone', set: 'dnaquiz', size: [1920, 1080], scale: 1.5, shows: 'The Layout Editor with the area of a paired phone',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit('layout');
            await ft.snap();
        }
    },

    {
        // The six pictures of "Dynamic Design" on the home page: the Layout Editor's own drawing of six layouts, from a plain player to every area in use. All six in the same window, which makes the drawing 16:9.
        id: 'layouts', set: 'dna', size: [1000, 715], scale: 1, shows: 'layout-1 … layout-6: the Layout Editor\'s drawing of six layouts',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit('layout');
            const chapters = view('Chapters', 'medium', { chapterStyle: 'steps' }), annotations = view('TimedContent', 'large'), transcript = view('Transcript', 'large');
            const layouts = [
                {},
                { bottom: [annotations] },
                { right: [transcript] },
                { left: [chapters], bottom: [annotations] },
                { top: [view('CustomHTML', 'small')], left: [chapters], right: [transcript], bottom: [view('TimedContent', 'medium')] },
                { circular: [view('TimedContent', 'medium')] }
            ];
            for (let n = 0; n < layouts.length; n++) {
                await page.evaluate(`(function(){
                    var layout = ${JSON.stringify(layouts[n])};
                    ['top', 'bottom', 'left', 'right', 'circular'].forEach(function(area){ window.myInstance.edit.setLayout(area, layout[area] || []); });
                    return true;
                })()`);
                await sleep(900);
                // Without the editor's frame, and without the scroll bar of the area behind it that shows at its lower edge
                const box = await page.rect('.layoutEditorMain .layoutEditor');
                await ft.snap({ x: box.x + 10, y: box.y + 10, width: box.width - 20, height: box.height - 20 }, { name: 'layout-' + (n + 1) });
            }
        }
    },

    {
        id: 'edit-chapters', set: 'dna', shows: 'The Chapters editor',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit('chapters');
            await ft.snap();
        }
    },

    {
        id: 'edit-transcripts', set: 'boat', shows: 'The Transcripts editor',
        async run(ft) {
            await ft.player(1, { time: 40 });
            await ft.edit('transcripts');
            await ft.snap();
        }
    },

    {
        id: 'quiz', set: 'planets', shows: 'A quiz over the video',
        async run(ft) {
            await ft.player(1, { time: 49.05 });
            await ft.snap();
        }
    },

    {
        id: 'quiz-results', set: 'planets', shows: 'The Quiz Results view after an answer',
        async run(ft, page) {
            await ft.player(1, { time: 49.05 });
            await page.click('.overlayElement .quizAnswer', { nth: 1 });
            await sleep(1500);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'pairing', set: 'dnaquiz', shows: 'A paired phone: the pairing dialog with its QR code (pairing), the dialog with the phone connected (pairing-connected), the phone (phone), a question on the phone (phone-quiz) and the votes on the player (quiz-vote)',
        async run(ft, page) {
            await ft.player(1, { time: 20 });
            await page.click('.pairingButton');
            await ft.dialog();
            const link = await page.waitFor(`(window.__ft.getState('pairing') || {}).link || null`, { what: 'the pairing link' });
            await sleep(800);
            await showPairingLink(page, link);
            await ft.snap(DIALOG, { pad: 20 });
            // The phone: a second page of the same browser, opened with the link the QR code holds
            const phone = await ft.page({ width: 390, height: 780, scale: 2, mobile: true });
            await phone.goto(link);
            await phone.waitFor(`!!(window.__ft && window.__ft.module('HypervideoModel') && document.querySelector('.companionPlayer .contentViewContainer'))`, { timeout: 40000, what: 'the phone to pair' });
            await sleep(1500);
            await ft.snap(DIALOG, { name: 'pairing-connected', pad: 20 });
            await ft.snap(null, { name: 'phone', of: phone });
            // The player plays into the first question (22.5 s): the phone is asked, the player counts the votes
            await page.press('Escape');
            await sleep(600);
            await ft.seek(21.6);
            await page.evaluate('window.myInstance.play(); true');
            await phone.waitForSelector('.quizSheetDialog .quizAnswer', { timeout: 20000 });
            await sleep(900);
            await ft.snap(null, { name: 'phone-quiz', of: phone });
            await phone.click('.quizSheetDialog .quizAnswer', { nth: 1 });
            await sleep(1200);
            await ft.calm();
            await ft.snap(null, { name: 'quiz-vote' });
        }
    },

    // ---------------------------------------------------------------- dialogs of the editor

    {
        id: 'create-hypervideo', set: 'dna', shows: 'The dialog of Create Hypervideo',
        async run(ft, page) {
            await ft.overview();
            await ft.edit();
            await page.click('.newHypervideoButton');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'hypervideo-settings', set: 'dna', shows: 'Hypervideo Settings',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await page.click('.titlebar .hypervideoEditButton');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'resources', set: 'dna', shows: 'Manage Resources',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await page.click('.manageResourcesButton');
            await ft.dialog();
            await page.waitForSelector(DIALOG + ' .resourceThumb');
            await sleep(1500);
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'resources-add', set: 'dna', shows: 'Add Resource: a pasted address with its preview',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await page.click('.manageResourcesButton');
            await ft.dialog();
            await page.click('.viewResources .resourceUpload');
            await sleep(900);
            // The preview comes from Wikipedia: one request. Without an answer the picture shows the empty form.
            await page.type('https://en.wikipedia.org/wiki/Nucleic_acid_double_helix', '#resourceInputTabURL input[type="text"], #resourceInputTabURL input:not([type])');
            await sleep(6000);
            await ft.calm();
            await ft.snap(await topDialog(page), { pad: 20 });
        }
    },

    {
        id: 'export', set: 'molecule', shows: 'The Export dialog',
        async run(ft, page) {
            await ft.player(1, { time: 120 });
            await ft.edit();
            await page.click('.exportButton');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'import', set: 'dna', shows: 'The Import dialog: where to give it a source (import-source), and the review of a file: what it contains and what to take from it (import)',
        async run(ft, page) {
            // Something to import: the project itself, exported as a bundle
            await ft.player(1, { started: false });
            const bundle = await page.evaluate(`window.myInstance.export({ format: 'json', scope: 'project', download: false }).then(function(file){ return typeof file.data === 'string' ? file.data : file.data.text(); })`);
            const file = path.join(ft.install.dir, 'zoom-in-on-dna.json');
            fs.writeFileSync(file, bundle);
            await ft.overview();
            await ft.edit();
            await page.click('.importButton');
            await ft.dialog();
            await ft.snap(DIALOG, { name: 'import-source', pad: 20 });
            await page.setFiles(DIALOG + ' input[type="file"]', [file]);
            await sleep(2500);
            await ft.calm();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    // ---------------------------------------------------------------- users and administration

    {
        id: 'login', set: 'dna', signedOut: true, shows: 'The sign-in box with its three tabs',
        async run(ft, page) {
            await ft.player(1, { started: false });
            await page.click('.startEditButton');
            await page.waitForSelector('.loginBox');
            await sleep(500);
            await ft.snap('.loginBox', { pad: 24 });
        }
    },

    {
        id: 'admin', set: 'dna', shows: 'admin-theme, admin-css, admin-advanced: the tabs of Administration (admin-overview is a shot of its own)',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await page.click('.adminSettingsButton');
            await ft.dialog();
            for (const [tab, name] of [['ChangeTheme', 'theme'], ['ChangeGlobalCSS', 'css'], ['Configuration', 'advanced']]) {
                await page.click(DIALOG + ' a[href="#' + tab + '"]');
                await sleep(800);
                await ft.calm();
                await ft.snap(DIALOG, { name: 'admin-' + name, pad: 20 });
            }
            // The rest of the Advanced Settings
            await ft.scrollDialog();
            await ft.snap(DIALOG, { name: 'admin-advanced-2', pad: 20 });
        }
    },

    {
        // From the example with a map, so that the tab shows a project title and Map chosen
        id: 'admin-overview', set: 'atlas', shows: 'The tab Overview presentation of Administration: the title, Grid or Map',
        async run(ft, page) {
            await ft.overview();
            await ft.edit();
            await page.click('.adminSettingsButton');
            await ft.dialog();
            await page.click(DIALOG + ' a[href="#OverviewPresentation"]');
            await sleep(800);
            await ft.calm();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'manage-users', set: 'dna', shows: 'Manage Users',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await ft.module('ManageUsersDialog', 'm.open()');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'my-settings', set: 'dna', shows: 'My Settings',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            await ft.module('UserManagement', 'm.showMySettings()');
            await ft.dialog();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        // From the example whose tags are groups of values with colours
        id: 'manage-tags', set: 'film', size: [1600, 1100], shows: 'Manage Tags: a group, its values and their colours',
        async run(ft) {
            await ft.overview();
            await ft.edit();
            await ft.module('ManageTagsDialog', 'm.open()');
            await ft.dialog();
            // The first tag that is a group of values, at the top of the list
            await ft.scrollDialog('.tagListItem:has(.tagListValues)');
            await ft.snap(DIALOG, { pad: 20 });
        }
    },


    // ---------------------------------------------------------------- sharing, themes, tags in timelines

    {
        // The addresses in the dialog are the local install's: the picture shows them on a made-up server
        id: 'share', set: 'molecule', shows: 'Share / Embed: Start at, the link, the embed code and the link to the overview',
        async run(ft, page) {
            await ft.player(1, { time: 120 });
            await page.click('.sharingWidget');
            await ft.dialog();
            await press(page, '#shareStartAt');
            await sleep(500);
            await page.evaluate(`(function(){
                var base = ${JSON.stringify(ft.base)};
                document.querySelectorAll('dialog[open] input, dialog[open] textarea').forEach(function(field){
                    if (typeof field.value === 'string' && field.value.indexOf(base) > -1) { field.value = field.value.split(base).join('https://example.org/'); }
                });
                return true;
            })()`);
            await ft.calm();
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'player-theme', set: 'dnatheme', shows: 'The player in the theme Starship, one of the themes with a lettering and a glow of their own',
        async run(ft) {
            await ft.player(1, { time: 71 });
            await ft.snap();
        }
    },

    {
        id: 'player-round', set: 'parliament', shows: 'The player in the theme White with round annotation thumbnails in a small view',
        async run(ft) {
            await ft.player(1, { time: 60 });
            await ft.snap();
        }
    },

    {
        // Occupy Wall Street, the first film of the example (on Vimeo, fetched once)
        id: 'timelines-tags', set: 'film', shows: 'A Timelines view with a row per tag: the values of a group in their colours, with a legend',
        async run(ft, page) {
            await ft.player(1, { time: 40 });
            await sleep(1500);
            await ft.calm();
            // Not over a row of the timelines, which shows a preview of the bar under the mouse
            await page.move(1300, 150);
            await sleep(400);
            await ft.snap();
        }
    },

    // ---------------------------------------------------------------- viewer variables and conditions

    {
        // A new viewer each time: what a viewer chose is remembered in the browser's storage
        id: 'variables', set: 'weather', shows: 'Viewer variables: the question that sets one (player-weather), the film for that answer (player-weather-region), Viewing as (variables-viewing-as), Shown when (variables-shown-when), the dialog Viewer variables (variables-manage), and an answer that sets a variable (variables-set)',
        async run(ft, page) {
            await ft.origin();
            await page.evaluate('localStorage.clear(); true');
            // The question at 5 s pauses the film for a viewer without a region
            await ft.player(1, { started: false });
            await page.click('.playButtonBig', { wait: false });
            await page.waitFor(`window.myInstance.currentTime >= 5 && !!document.querySelector('.overlayElement.active .quizAnswer')`, { timeout: 30000, what: 'the question at 5 s' });
            await sleep(1500);
            await ft.calm();
            await ft.snap(null, { name: 'player-weather' });
            // The third answer (Harbour) sets the region; the film goes on for it
            await page.click('.overlayElement.active .quizAnswer', { nth: 2 });
            await page.waitFor('window.myInstance.currentTime > 14', { timeout: 30000, what: 'the film to play on after the answer' });
            await page.evaluate('window.myInstance.pause(); true');
            await sleep(1200);
            await ft.calm();
            await ft.snap(null, { name: 'player-weather-region' });

            // The editor: what the timeline shows for one viewer
            await ft.seek(3);
            await ft.edit('overlays');
            await press(page, '.timelineFilterButton[data-filter="viewer"]');
            await page.waitForSelector('.timelineFilterPanel .viewerFilter');
            // As a viewer in the harbour, and only what that viewer sees: the video and the timeline show one forecast instead of all four on top of each other
            await page.evaluate(`(function(){
                var panel = document.querySelector('.timelineFilterPanel'), region = panel.querySelector('.viewerFilterRow select'), only = panel.querySelector('.viewerFilterOnly input');
                if (region) { region.value = 'harbour'; region.dispatchEvent(new Event('change', { bubbles: true })); }
                if (only && !only.checked) { only.click(); }
                return true;
            })()`);
            await sleep(900);
            if (!(await page.exists('.timelineFilterPanel .viewerFilter'))) {
                await press(page, '.timelineFilterButton[data-filter="viewer"]');
                await page.waitForSelector('.timelineFilterPanel .viewerFilter');
            }
            await sleep(600);
            await ft.calm();
            await ft.snap(null, { name: 'variables-viewing-as' });
            await page.press('Escape');
            await sleep(400);

            // The condition of a text that only viewers in the harbour see
            const found = await page.evaluate(`(function(){
                var overlays = window.__ft.module('HypervideoModel').overlays.filter(function(overlay){
                    var data = overlay.data || {};
                    return data.type === 'text' && data.condition && data.condition.region === 'harbour';
                });
                if (!overlays.length) { return false; }
                window.__ft.module('OverlaysController').selectOverlay(overlays[0]);
                return true;
            })()`);
            if (!found) { throw new Error('no text overlay with the condition region = harbour'); }
            await sleep(900);
            await press(page, '.editPropertiesContainer .shownWhenButton');
            await ft.dialog('dialog[open].variablesDialog, .variablesDialog dialog[open], dialog[open]');
            await ft.snap(await topDialog(page), { name: 'variables-shown-when', pad: 20 });
            await page.press('Escape');
            await sleep(600);

            // The variables of the project
            await ft.module('VariablesEditor', 'm.manage()');
            await ft.dialog();
            await ft.snap(await topDialog(page), { name: 'variables-manage', pad: 20 });
            await page.press('Escape');
            await sleep(600);

            // The question: each answer sets the region
            await ft.selectOverlay('quiz', 5.4);
            await page.evaluate(`(function(){
                var details = document.querySelector('.infoAreaRight .infoAreaRightTabContent.active details');
                if (details) { details.open = true; }
                return true;
            })()`);
            await sleep(500);
            // From the question's type down to the answer Harbour: the first two answers, the first one open
            await wholePanel(ft, page, 'variables-set', { from: '.column-4:has(.quizTypeSelect) > label', to: '.answerWrapper:nth-child(3) .quizAnswerText' });
        }
    },

    {
        // A quiz overlay is asked on the paired phones too: the phone's question (phone-quiz-overlay) and the votes drawn into the overlay on the player (quiz-vote-overlay)
        id: 'quiz-vote-overlay', set: 'room', shows: 'A quiz overlay voted on by a paired phone: the phone (phone-quiz-overlay) and the player (quiz-vote-overlay)',
        async run(ft, page) {
            await ft.player(1, { time: 40 });
            await page.click('.pairingButton');
            await ft.dialog();
            const link = await page.waitFor(`(window.__ft.getState('pairing') || {}).link || null`, { what: 'the pairing link' });
            const phone = await ft.page({ width: 390, height: 780, scale: 2, mobile: true });
            await phone.goto(link);
            await phone.waitFor(`!!(window.__ft && window.__ft.module('HypervideoModel') && document.querySelector('.companionPlayer'))`, { timeout: 40000, what: 'the phone to pair' });
            await sleep(1500);
            await page.press('Escape');
            await sleep(600);
            // The player plays into the question (48.9 s): the phone is asked, the overlay counts the votes
            await ft.seek(47.6);
            await page.evaluate('window.myInstance.play(); true');
            await phone.waitForSelector('.quizSheetDialog .quizAnswer', { timeout: 20000 });
            await sleep(900);
            await ft.snap(null, { name: 'phone-quiz-overlay', of: phone });
            await phone.click('.quizSheetDialog .quizAnswer', { nth: 1 });
            await sleep(1200);
            await ft.calm();
            await ft.snap();
        }
    },

    // ---------------------------------------------------------------- working together

    // Three shots of the set team, in this order: the first needs the annotations as team() made them, the last saves the hypervideo.

    {
        // The timelines alone: the whole window in My Annotations is the picture edit-annotations
        id: 'collab-annotations', set: 'team', shows: 'My Annotations in a team: one\'s own timeline and, below it, those of the others',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit('annotations');
            await page.waitFor(`document.querySelectorAll('.otherUsersContainer.active .userTimelineWrapper').length === 2`, { what: 'the timelines of Ada and Jonas' });
            await ft.snap(await around(page, ['.viewVideo .annotationTimeline', '.viewVideo .otherUsersContainer']));
        }
    },

    {
        id: 'collab-settings-locked', set: 'team', shows: 'Administration while another admin has it open: the form greyed, who is editing, her chip in the dialog\'s title bar',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await ft.edit();
            const ada = await ft.as(ADA);
            await ada.player(1, { started: false });
            await ada.edit();
            await ada.page.click('.adminSettingsButton');
            await ada.page.waitFor(`window.__ft.module('Collaboration').hasLock('settings', 'global')`, { what: 'Ada to hold the settings' });
            await page.click('.adminSettingsButton');
            await ft.dialog();
            await page.waitFor(`!!document.querySelector('dialog.ft-dialog.collabLocked[open] .dialogCollabMessage.error.active') && !!document.querySelector('dialog[open] .dialogPresence .collaborationChip.editing')`, { timeout: 30000, what: 'Administration locked by Ada' });
            await ft.snap(DIALOG, { pad: 20 });
        }
    },

    {
        id: 'collab-locked', set: 'team', shows: 'Colleagues at one hypervideo: their chips in the title bar (collab-presence), locked out of Overlays while Ada edits them (collab-locked, collab-locked-notice), the notice of her saved change (collab-changed), and a save over it (collab-conflict)',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            // Ada, an admin, edits the overlays, which gives her the hypervideo; Jonas works on his annotations
            const ada = await ft.as(ADA);
            await ada.player(1, { started: false });
            await ada.edit('overlays');
            await ada.page.waitFor(`window.__ft.module('Collaboration').hasLock()`, { what: 'Ada to hold the hypervideo' });
            const jonas = await ft.as(JONAS);
            await jonas.player(1, { started: false });
            await jonas.edit('annotations');
            // Entering the editor asks the server at once who else is editing
            await ft.edit();
            await page.waitFor(`document.querySelectorAll('.titlebar .collaborationPresence .collaborationChip').length === 2 && !!document.querySelector('.titlebar .collaborationPresence .collaborationChip.editing')`, { timeout: 30000, what: 'the chips of Ada (with the ring) and Jonas' });
            // The mouse on Ada's chip, for the tooltip that says what the ring means
            const chip = await page.rect('.titlebar .collaborationPresence .collaborationChip.editing');
            await page.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
            await page.waitForSelector('.ftTooltip:popover-open');
            await sleep(400);
            // The right end of the title bar only, from just left of the tooltip: narrow, so that the page shows the chips at their size
            const bar = await around(page, ['.titlebar .titlebarActionButtonContainer', '.ftTooltip']), tip = await page.rect('.ftTooltip'), left = tip.x - 8;
            await ft.snap({ x: left, y: bar.y, width: bar.x + bar.width - left, height: bar.height }, { name: 'collab-presence', pad: 12 });
            await ft.calm();
            // Into the mode Ada is in: refused
            await ft.edit('overlays');
            await page.waitFor(`document.querySelectorAll('.sidebar button.editMode.collabLocked').length === 4 && !!document.querySelector(${JSON.stringify(NOTICE + ' .collabTakeoverButton')}) && document.querySelector('.viewVideo .collabBlocker').getClientRects().length > 0`, { timeout: 30000, what: 'the lock: four badges, the notice, the sheet over the player' });
            await ft.snap();
            const beside = ['.sidebar .saveButton', '.sidebar [data-viewmode="video"] [data-editmode="annotations"]', NOTICE];
            await ft.snap(await around(page, beside), { name: 'collab-locked-notice', pad: 10 });
            // Ada saves (nothing but the hypervideo's time of change) and leaves the editor, which gives the hypervideo back
            await ada.module('HypervideoModel', `m.newUnsavedChange('overlays'); m.save()`);
            await ada.page.waitFor(`window.__ft.getState('unsavedChanges') === false`, { what: 'Ada\'s save' });
            await ada.page.click('.leaveEditModeButton');
            await ada.page.waitFor(`window.__ft.getState('editMode') === false`, { what: 'Ada to leave the editor' });
            // The next question to the server (every 5 s while editing) brings both
            await page.waitFor(`!!document.querySelector(${JSON.stringify(NOTICE + ' .collabRefreshButton')}) && !document.querySelector(${JSON.stringify(NOTICE + ' .collabTakeoverButton')})`, { timeout: 30000, what: 'the notice of Ada\'s change, alone' });
            await sleep(300);
            await ft.snap(await around(page, beside), { name: 'collab-changed', pad: 10 });
            // A save over Ada's, without Refresh first. The last step: the page now has unsaved changes and would ask before it goes anywhere else.
            await ft.module('HypervideoModel', `m.newUnsavedChange('overlays')`);
            await page.click('.sidebar .saveButton');
            await page.waitForSelector(DIALOG + ' .saveConflict');
            await ft.dialog();
            await ft.snap(DIALOG, { name: 'collab-conflict', pad: 20 });
        }
    },

    // ---------------------------------------------------------------- the Examples page

    // One picture for each example of examples.html that has none among the pictures above (those show Zoom in on DNA, Field Trip, Follow the Molecule, Parliament, Explore the Picture, the two quizzes, Film Analysis and the weather report). Named after the example's folder.

    {
        id: 'example-layers-of-a-painting', set: 'layers', shows: 'Examples page, Layers of a Painting: the lens under the mouse shows the infrared picture',
        async run(ft, page) {
            await ft.player(1, { time: 16 });
            const film = await page.rect('.hypervideo video');
            await page.move(film.x + film.width * 0.42, film.y + film.height * 0.5);
            await sleep(900);
            await ft.snap();
        }
    },

    {
        id: 'example-how-we-know-beirut', set: 'beirut', shows: 'Examples page, The Beirut Port Explosion: the film with its notes and materials beside it',
        async run(ft) {
            await ft.player(1, { time: 261 });
            await ft.snap();
        }
    },

    {
        id: 'example-tracking-the-ghost-fleet', set: 'fleet', shows: 'Examples page, Tracking the Ghost Fleet: the film with its notes and materials beside it',
        async run(ft) {
            await ft.player(1, { time: 21 });
            await ft.snap();
        }
    },

    {
        id: 'example-two-trails-mh17', set: 'buk', shows: 'Examples page, The Route of the Buk: the film with its notes and materials beside it',
        async run(ft) {
            await ft.player(1, { time: 176 });
            await ft.snap();
        }
    },

    {
        id: 'example-companion-screen', set: 'companion', shows: 'Examples page, Companion Screen: the player with the pairing dialog and its QR code',
        async run(ft, page) {
            await ft.player(1, { time: 71 });
            await page.click('.pairingButton');
            await ft.dialog();
            const link = await page.waitFor(`(window.__ft.getState('pairing') || {}).link || null`, { what: 'the pairing link' });
            await sleep(800);
            await showPairingLink(page, link);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'example-the-room-decides', set: 'forks', shows: 'Examples page, The Room Decides: its overview, the scenes of the story on a map',
        async run(ft, page) {
            await ft.overview();
            await page.waitForSelector('.overviewMapMarker');
            await sleep(1500);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        // A new viewer, who is asked for a place; the answer is a city, and the figures are those the weather service gives for it on the day of the picture
        id: 'example-weather-where-you-are', set: 'forecast', shows: 'Examples page, Location-based Live Weather: the forecast for a chosen city, with the figures of the day',
        async run(ft, page) {
            await ft.origin();
            await page.evaluate('localStorage.clear(); true');
            await ft.player(1, { started: false });
            await page.click('.playButtonBig', { wait: false });
            await page.waitFor(`!!document.querySelector('.overlayElement.active .quizAnswer')`, { timeout: 30000, what: 'the question for the place' });
            await sleep(1200);
            await page.click('.overlayElement.active .quizAnswer', { nth: 0 });
            await page.waitFor('window.myInstance.currentTime > 13.5', { timeout: 40000, what: 'the film to play on to the temperature' });
            await page.evaluate('window.myInstance.pause(); true');
            await sleep(1200);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'example-fold-along', set: 'boat', shows: 'Examples page, Fold-Along: a step of the boat, with the steps as a line below the film',
        async run(ft) {
            await ft.player(1, { time: 57 });
            await ft.snap();
        }
    },

    {
        id: 'example-a-map-as-the-story', set: 'atlas', shows: 'Examples page, 30 Years of Climate Change: its overview, the ten places on a map of the world',
        async run(ft, page) {
            await ft.overview();
            await page.waitForSelector('.overviewMapMarker');
            await sleep(1500);
            await ft.calm();
            await ft.snap();
        }
    },

    {
        id: 'example-hirmeos', set: 'hirmeos', shows: 'Examples page, HIRMEOS: the film with its transcript beside it and the papers below',
        async run(ft) {
            await ft.player(1, { time: 59 });
            await ft.snap();
        }
    },

    {
        id: 'example-trump-un-debate', set: 'trump', shows: 'Examples page, Donald Trump Addresses the UN General Debate: the speech with its transcript and Wikipedia articles below',
        async run(ft) {
            await ft.player(1, { time: 1477 });
            await ft.snap();
        }
    },

    {
        id: 'example-slavin', set: 'slavin', shows: 'Examples page, Slavin: the film with a photograph beside it and the tabs of its two languages',
        async run(ft) {
            await ft.player(1, { time: 198 });
            await ft.snap();
        }
    },

    {
        id: 'example-inside-science', set: 'science', shows: 'Examples page, Inside Science: the film with its transcript and Wikipedia articles below',
        async run(ft) {
            await ft.player(8, { time: 191 });
            await ft.snap();
        }
    },

    // ---------------------------------------------------------------- installation

    {
        id: 'setup', set: 'empty', size: [1280, 1000], shows: 'setup-1 … setup-4: the steps of the setup wizard',
        async run(ft, page) {
            // An install without data sends its visitor to the wizard
            await page.goto(ft.base + 'index.html');
            await page.waitFor(`/setup\\.html$/.test(location.pathname) && !!document.querySelector('#panel-1')`, { what: 'the setup wizard' });
            await sleep(2500);
            await ft.snap('.setup-wizard', { name: 'setup-1', pad: 28 });
            await page.click('#btn-next');
            await page.waitForSelector('#field-email');
            await page.type('admin@example.org', '#field-email');
            await page.type('Ada Okafor', '#field-name');
            await page.type('a-long-passphrase', '#field-password');
            await page.type('a-long-passphrase', '#field-confirm');
            // Out of the last field, so that the form is checked and Continue is offered
            await page.press('Tab');
            await sleep(500);
            await ft.calm();
            await ft.snap('.setup-wizard', { name: 'setup-2', pad: 28 });
            await page.click('#btn-next');
            await page.waitForSelector('#cfg-overviewmode');
            await sleep(900);
            await ft.calm();
            await ft.snap('.setup-wizard', { name: 'setup-3', pad: 28 });
            await page.click('#btn-next');
            await page.waitForSelector('#cfg-theme .themeItem');
            await sleep(900);
            await ft.calm();
            await ft.snap('.setup-wizard', { name: 'setup-4', pad: 28 });
        }
    }

];
