/*
 * A small driver for Google Chrome over the DevTools protocol, without dependencies: it starts the installed Chrome (headless unless asked otherwise) with a profile of its own, and gives each page the few things a screenshot needs: go to an address, run an expression, wait for something, click, type, and take a picture of the viewport or of one element. Node 22 or newer (its built-in WebSocket and fetch).
 *
 *     const browser = await launch();
 *     const page = await browser.page({ width: 1280, height: 800, scale: 2 });
 *     await page.goto('https://localhost/…'); await page.waitForSelector('.titlebar'); await page.shot('out.png', '.titlebar');
 *     await page.close(); await browser.close();
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CHROMES = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
];

const KEYS = { Escape: 27, Enter: 13, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39 };

export async function launch({ headed = false } = {}) {

    const binary = CHROMES.find((file) => file && fs.existsSync(file));
    if (!binary) { throw new Error('No Google Chrome found. Set CHROME to the path of its binary.'); }

    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'frametrail-screenshots-'));
    const child = spawn(binary, [
        ...(headed ? [] : ['--headless=new']),
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        '--no-first-run', '--no-default-browser-check', '--disable-search-engine-choice-screen',
        // The local server's certificate is self-signed
        '--ignore-certificate-errors',
        // A video may start without a click, and stays silent
        '--autoplay-policy=no-user-gesture-required', '--mute-audio',
        // Two pages of this browser find each other directly (a player and the phone paired with it)
        '--disable-features=WebRtcHideLocalIpsWithMdns',
        '--hide-scrollbars', '--lang=en-US', '--window-size=1400,1000',
        'about:blank'
    ], { stdio: 'ignore' });

    // Chrome writes the port it chose into its profile
    const portFile = path.join(profile, 'DevToolsActivePort');
    let port = null;
    for (let i = 0; i < 150 && !port; i++) {
        await sleep(100);
        if (fs.existsSync(portFile)) { port = parseInt(fs.readFileSync(portFile, 'utf8').split('\n')[0], 10) || null; }
    }
    if (!port) { child.kill(); throw new Error('Chrome did not open its DevTools port.'); }

    return {
        page: (options) => openPage(port, options),
        async close() {
            const gone = new Promise((resolve) => child.once('exit', resolve));
            child.kill();
            await Promise.race([gone, sleep(3000)]);
            fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        }
    };

}

async function openPage(port, { width = 1280, height = 800, scale = 2, mobile = false, init = [] } = {}) {

    const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0;
    const pending = new Map(), errors = [], logs = [];

    ws.onmessage = (message) => {
        const data = JSON.parse(message.data);
        if (data.id && pending.has(data.id)) {
            const { resolve, reject } = pending.get(data.id);
            pending.delete(data.id);
            data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
        } else if (data.method === 'Runtime.exceptionThrown') {
            const details = data.params.exceptionDetails;
            errors.push(details.exception && details.exception.description ? details.exception.description : details.text);
        } else if (data.method === 'Runtime.consoleAPICalled') {
            const text = data.params.args.map((arg) => arg.value !== undefined ? arg.value : arg.description).join(' ');
            (data.params.type === 'error' ? errors : logs).push(text);
        }
    };

    // No answer within a minute is an error, never a wait without end
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const n = ++id;
        const timer = setTimeout(() => { pending.delete(n); reject(new Error(method + ' got no answer in 60 s')); }, 60000);
        pending.set(n, { resolve: (value) => { clearTimeout(timer); resolve(value); }, reject: (error) => { clearTimeout(timer); reject(error); } });
        ws.send(JSON.stringify({ id: n, method, params }));
    });

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Security.setIgnoreCertificateErrors', { ignore: true });
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const source of init) { await send('Page.addScriptToEvaluateOnNewDocument', { source }); }

    const quote = (value) => JSON.stringify(value);

    const page = {

        send, errors, logs, width, height, scale,

        async viewport(w, h, s = page.scale, isMobile = mobile) {
            page.width = w; page.height = h; page.scale = s;
            await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: isMobile });
        },

        async evaluate(expression, timeout = 20000) {
            const result = await Promise.race([
                send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }),
                sleep(timeout).then(() => { throw new Error('no result in ' + timeout + ' ms: ' + expression.slice(0, 100)); })
            ]);
            if (result.exceptionDetails) {
                throw new Error((result.exceptionDetails.exception && result.exceptionDetails.exception.description) || result.exceptionDetails.text);
            }
            return result.result.value;
        },

        // Through about:blank, so that an address differing only in its hash is a fresh load too
        async goto(url) {
            await send('Page.navigate', { url: 'about:blank' });
            await sleep(150);
            await send('Page.navigate', { url });
        },

        // Waits until an expression is truthy and returns its value
        async waitFor(expression, { timeout = 20000, every = 150, what = null } = {}) {
            const end = Date.now() + timeout;
            let last = null;
            while (Date.now() < end) {
                try {
                    const value = await page.evaluate(expression, 10000);
                    if (value) { return value; }
                } catch (error) { last = error; }
                await sleep(every);
            }
            throw new Error('waited ' + timeout + ' ms for ' + (what || expression.slice(0, 120)) + (last ? ' (' + last.message.split('\n')[0] + ')' : ''));
        },

        // Waits until an element is there and takes up room on the page
        waitForSelector(selector, options = {}) {
            return page.waitFor(`(function(){ var el = document.querySelector(${quote(selector)}); return !!(el && el.getClientRects().length); })()`, Object.assign({ what: selector }, options));
        },

        // Waits until no element matches, or none that takes up room
        waitForGone(selector, options = {}) {
            return page.waitFor(`(function(){ var el = document.querySelector(${quote(selector)}); return !(el && el.getClientRects().length); })()`, Object.assign({ what: 'no ' + selector }, options));
        },

        exists(selector) {
            return page.evaluate(`(function(){ var el = document.querySelector(${quote(selector)}); return !!(el && el.getClientRects().length); })()`);
        },

        rect(selector, nth = 0) {
            return page.evaluate(`(function(){
                var el = document.querySelectorAll(${quote(selector)})[${nth}];
                if (!el) { return null; }
                var box = el.getBoundingClientRect();
                return { x: box.left, y: box.top, width: box.width, height: box.height };
            })()`);
        },

        // A real click in the middle of an element, after scrolling it into view
        async click(selector, { nth = 0, wait = true } = {}) {
            if (wait && nth === 0) { await page.waitForSelector(selector); }
            const box = await page.evaluate(`(function(){
                var el = document.querySelectorAll(${quote(selector)})[${nth}];
                if (!el) { return null; }
                el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                var box = el.getBoundingClientRect();
                return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
            })()`);
            if (!box) { throw new Error('nothing to click: ' + selector); }
            await page.clickAt(box.x, box.y);
        },

        async clickAt(x, y, count = 1) {
            await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            for (let n = 1; n <= count; n++) {
                await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: n });
                await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: n });
            }
        },

        move(x, y) {
            return send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        },

        // Types into the element that has the focus (click it first), or into the one given
        async type(text, selector = null) {
            if (selector) { await page.click(selector); await sleep(100); }
            await send('Input.insertText', { text });
        },

        async press(key) {
            const code = KEYS[key];
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
        },

        // A picture of the viewport, of an element (a selector) or of a rectangle. pad adds room around an element, kept inside the viewport. The format follows the file's ending: .png, .webp or .jpg (the latter two with a quality, 0 to 100).
        async shot(file, clip = null, { pad = 0, quality = 90 } = {}) {
            let box = (typeof clip === 'string') ? await page.rect(clip) : clip;
            if (typeof clip === 'string' && !box) { throw new Error('nothing to photograph: ' + clip); }
            const format = { '.png': 'png', '.webp': 'webp', '.jpg': 'jpeg', '.jpeg': 'jpeg' }[path.extname(file).toLowerCase()];
            if (!format) { throw new Error('a picture is a .png, .webp or .jpg file: ' + file); }
            const params = { format };
            if (format !== 'png') { params.quality = quality; }
            let width = page.width, height = page.height;
            if (box) {
                const x = Math.max(0, Math.floor(box.x - pad)), y = Math.max(0, Math.floor(box.y - pad));
                const right = Math.min(page.width, Math.ceil(box.x + box.width + pad)), bottom = Math.min(page.height, Math.ceil(box.y + box.height + pad));
                if (right <= x || bottom <= y) { throw new Error('the part to photograph is outside the viewport: ' + JSON.stringify(box)); }
                width = right - x; height = bottom - y;
                params.clip = { x, y, width, height, scale: 1 };
            }
            const { data } = await send('Page.captureScreenshot', params);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, Buffer.from(data, 'base64'));
            return { file, width: Math.round(width * page.scale), height: Math.round(height * page.scale) };
        },

        // Gives a file input its files, as the file chooser would
        async setFiles(selector, files) {
            const { root } = await send('DOM.getDocument', { depth: 0 });
            const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
            if (!nodeId) { throw new Error('no file input: ' + selector); }
            await send('DOM.setFileInputFiles', { nodeId, files });
        },

        async close() {
            await fetch('http://127.0.0.1:' + port + '/json/close/' + target.id).catch(() => {});
            ws.close();
        }

    };

    await page.viewport(width, height, scale);

    return page;

}
