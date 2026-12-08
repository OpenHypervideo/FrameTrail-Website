/*
 * What a shot needs to know about FrameTrail: how to sign in, how to tell that the player or the overview stands, how to get into an edit mode, and how to wait for a dialog. Everything goes through the page as a visitor would use it (addresses, clicks, the public API of window.myInstance) where that is practical, and through FrameTrail's internal instance (window.__ft) where it is not.
 */

import { sleep } from './cdp.mjs';

// The account every example in FrameTrail-Examples ships with (named in its README)
export const DEMO = { mail: 'demo@frametrail.org', passwd: 'demodemo' };

// Runs before the page's own scripts: keeps FrameTrail's internal instance (module(), getState(), changeState()) as window.__ft. The public window.myInstance does not give access to modules.
export const HOOK = `
(function(){
    var frametrail;
    Object.defineProperty(window, 'FrameTrail', {
        configurable: true,
        get: function(){ return frametrail; },
        set: function(value){
            frametrail = value;
            if (value && typeof value.defineModule === 'function' && !value.__screenshots) {
                var defineModule = value.defineModule;
                value.defineModule = function(name, definition){
                    return defineModule.call(this, name, function(instance){
                        if (instance && typeof instance.changeState === 'function') { window.__ft = instance; }
                        return definition.apply(this, arguments);
                    });
                };
                value.__screenshots = true;
            }
        }
    });
})();
`;

const quote = (value) => JSON.stringify(value);

export function app(page, install) {

    const base = install.url;

    const post = (fields) => page.evaluate(`fetch(${quote(base + '_server/ajaxServer.php')}, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(${quote(fields)})
    }).then(function(response){ return response.text(); })`);

    const ft = {

        page, base, install,

        // A page of the install, so that requests to its server come from the same origin
        async origin() {
            await page.goto(base + 'favico.png');
            await page.waitFor(`location.href.indexOf(${quote(base)}) === 0 && document.readyState === 'complete'`, { what: 'the install at ' + base });
        },

        async login(account = DEMO) {
            await ft.origin();
            const answer = await post({ a: 'userLogin', mail: account.mail, passwd: account.passwd });
            let code = null;
            try { code = String(JSON.parse(answer).code); } catch (error) {}
            if (code !== '0') { throw new Error('sign-in failed at ' + base + ': ' + answer.slice(0, 200)); }
        },

        async logout() {
            await ft.origin();
            await post({ a: 'userLogout' });
        },

        // Loads index.html with a hash route and waits until FrameTrail has built its interface and its start screen is gone (it covers the whole player, title bar included, until the page is ready, and takes about a second to leave)
        async load(hash = '') {
            await page.goto(base + 'index.html' + hash);
            await page.waitFor(`(function(){
                if (/setup\\.html$/.test(location.pathname)) { throw new Error('the install went to the setup wizard: its _data is not set up'); }
                return !!(window.__ft && window.myInstance && document.querySelector('.titlebar') && !document.querySelector('.loadingScreen.open'));
            })()`, { timeout: 40000, what: 'FrameTrail at ' + base + hash });
            await sleep(600);
            await ft.calm();
        },

        // The mouse away from everything that reacts to it (the bottom left corner: no button, no tooltip, no hover), the sign FrameTrail shows on the video at every play and pause gone (it takes 1.8 seconds to come and go, which is where a picture taken after ft.start() would catch it), and the areas around the video standing still: FrameTrail scrolls each of them smoothly to what is active when the player opens and at every jump in time, which takes up to a second and leaves the active annotation off centre in a picture taken during it
        async calm() {
            await page.move(1, page.height - 1);
            await page.evaluate(`(function(){
                document.querySelectorAll('.playbackIndicator').forEach(function(el){ el.getAnimations().forEach(function(animation){ animation.finish(); }); });
                window.__calmScroll = null;
                return true;
            })()`);
            await page.waitFor(`(function(){
                var now = Array.from(document.querySelectorAll('.contentViewScroll')).map(function(el){ return el.scrollLeft + ',' + el.scrollTop; }).join(' '),
                    still = window.__calmScroll === now;
                window.__calmScroll = now;
                return still;
            })()`, { timeout: 8000, every: 100, what: 'the areas around the video to stop scrolling' });
        },

        // The player of a hypervideo. time: where it stands. started: played once and paused, so that the start button is gone and the picture is the video's own at that time.
        async player(id, { time = 0, started = true } = {}) {
            await ft.load('#hypervideo=' + id + (time && !started ? '&t=' + time : ''));
            await page.waitForSelector('.viewVideo');
            if (started) { await ft.start(time); }
            await ft.calm();
        },

        // Plays until the video really runs, pauses and goes to the time
        async start(time = 0) {
            // An embedded player (YouTube, Vimeo) may not be ready for the first click: ask again until the time moves
            const from = await page.evaluate('window.myInstance.currentTime || 0');
            let runs = false;
            for (let attempt = 0; attempt < 10 && !runs; attempt++) {
                if (await page.exists('.playButtonBig')) { await page.click('.playButtonBig', { wait: false }); } else { await page.evaluate('window.myInstance.play(); true'); }
                runs = await page.waitFor(`window.myInstance.currentTime > ${from} + 0.2`, { timeout: 4000 }).catch(() => false);
            }
            if (!runs) { throw new Error('the video did not start playing'); }
            await page.evaluate('window.myInstance.pause(); true');
            await sleep(300);
            await ft.seek(time);
        },

        async seek(time) {
            await page.evaluate(`window.myInstance.currentTime = ${Number(time)}; true`);
            await sleep(300);
            await page.waitFor(`window.__ft.getState('videoWorking') !== true`, { timeout: 30000, what: 'the video to arrive at ' + time + ' s' });
            await sleep(900);
        },

        async overview() {
            await ft.load('#overview');
            await page.waitForSelector('.viewOverview');
            await sleep(500);
        },

        // Into the editor (signed in: straight away) and into one of its modes: preview, layout, overlays, chapters, transcripts, annotations; on the overview: preview, map
        async edit(mode = 'preview') {
            if (!(await page.evaluate(`document.querySelector('.frametrail-body').classList.contains('editActive')`))) {
                await page.click('.startEditButton');
                await page.waitFor(`document.querySelector('.frametrail-body').classList.contains('editActive')`, { what: 'the editor' });
                await sleep(500);
            }
            if ((await page.evaluate(`window.__ft.getState('editMode')`)) !== mode) {
                await page.click('.sidebar [data-editmode=' + quote(mode) + ']');
                await page.waitFor(`window.__ft.getState('editMode') === ${quote(mode)}`, { what: 'edit mode ' + mode });
            }
            await sleep(900);
            await ft.calm();
        },

        // Scrolls what scrolls inside the dialog on top: to its end, or until an element of it is at the top
        async scrollDialog(selector = null) {
            await page.evaluate(`(function(){
                var all = document.querySelectorAll('dialog[open]'), dialog = all[all.length - 1], target = ${selector ? 'dialog.querySelector(' + quote(selector) + ')' : 'null'};
                if (target) { target.scrollIntoView({ block: 'start' }); return true; }
                dialog.querySelectorAll('*').forEach(function(el){
                    var overflow = getComputedStyle(el).overflowY;
                    if (el.scrollHeight - el.clientHeight > 4 && (overflow === 'auto' || overflow === 'scroll')) { el.scrollTop = el.scrollHeight; }
                });
                return true;
            })()`);
            await sleep(500);
        },

        // The dialog that is open, once it has taken its place
        async dialog(selector = 'dialog[open]') {
            await page.waitForSelector(selector);
            await sleep(700);
            await ft.calm();
            return selector;
        },

        // Selects the overlay of a type that is shown at a time (Overlays mode), as a click on it would
        async selectOverlay(type, time) {
            const found = await page.evaluate(`(function(){
                var overlays = window.__ft.module('HypervideoModel').overlays.filter(function(overlay){
                    var data = overlay.data || {};
                    return data.type === ${quote(type)} && data.start <= ${Number(time)} && data.end >= ${Number(time)};
                });
                if (!overlays.length) { return false; }
                window.__ft.module('OverlaysController').selectOverlay(overlays[0]);
                return true;
            })()`);
            if (!found) { throw new Error('no ' + type + ' overlay at ' + time + ' s'); }
            await sleep(900);
            await ft.calm();
        },

        // Selects the annotation that is shown at a time (My Annotations mode) and opens its properties, as its pencil in the list of annotations would
        async selectAnnotation(time) {
            const found = await page.evaluate(`(function(){
                var annotations = window.__ft.module('HypervideoModel').annotations.filter(function(annotation){
                    var data = annotation.data || {};
                    return data.start <= ${Number(time)} && data.end >= ${Number(time)};
                });
                if (!annotations.length) { return false; }
                window.__ft.module('AnnotationsController').selectAnnotation(annotations[0]);
                window.__ft.module('AnnotationsController').openProperties(annotations[0]);
                return true;
            })()`);
            if (!found) { throw new Error('no annotation at ' + time + ' s'); }
            await sleep(900);
            await ft.calm();
        },

        // A tab of the editor's panel beside the video: 'list' (My Annotations only), 'add' or 'properties'
        async infoTab(name) {
            await page.evaluate(`window.__ft.module('ViewVideo').switchInfoTab(${quote(name)}); true`);
            await sleep(700);
            await ft.calm();
        },

        module(name, call) {
            return page.evaluate(`(function(){ var m = window.__ft.module(${quote(name)}); ${call}; return true; })()`);
        }

    };

    return ft;

}
