/*
 * Checks the pages of the site (every *.html in the root), which are written by hand:
 *
 * - links: every local href and src leads to a file, and every #anchor to an id of the page it names;
 * - navigation: the Tutorials dropdown lists the same pages on every page, and every row of tutorial circles lists those pages too;
 * - pictures: every <img> of images/app/ has the width and height its file gives it (half its pixels: the pictures are taken at twice the size they are shown at) and an alt text;
 * - the FAQ: the JSON-LD block in the head of faq.html says what the visible questions and answers say;
 * - the sitemap: every address in it is a page that exists, and every tutorial is in it.
 *
 *     node dev/check-pages.mjs           # lists what is wrong, exit 1 when something is
 *     node dev/check-pages.mjs --fix     # writes the picture sizes and the FAQ's JSON-LD, then lists what is left
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = process.argv.includes('--fix');

const pages = fs.readdirSync(ROOT).filter((name) => name.endsWith('.html')).sort();
const text = Object.fromEntries(pages.map((name) => [name, fs.readFileSync(path.join(ROOT, name), 'utf8')]));
const problems = [], fixed = [];
const problem = (page, what) => problems.push(page + ': ' + what);

// ---------------------------------------------------------------- links and anchors

const ids = Object.fromEntries(pages.map((name) => [name, new Set([...text[name].matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]))]));

for (const page of pages) {
    // Of real tags only: code shown on a page (&lt;a href="…"&gt;) is text
    const values = [...text[page].matchAll(/<[a-zA-Z][^>]*>/g)].flatMap((tag) => [...tag[0].matchAll(/\s(?:href|src)="([^"]*)"/g)].map((match) => match[1]));
    for (const value of values) {
        if (!value || value === '#' || /^(https?:|mailto:|data:|\/\/)/.test(value)) { continue; }
        const [file, anchor] = value.split('#');
        let target = (file === '' ? page : (file === './' ? 'index.html' : file)).split('?')[0];
        if (target.endsWith('/')) { target += 'index.html'; }
        if (!fs.existsSync(path.join(ROOT, target))) { problem(page, 'no such file: ' + value); continue; }
        if (anchor && ids[target] && !ids[target].has(anchor)) { problem(page, 'no such anchor: ' + value); }
    }
}

// ---------------------------------------------------------------- navigation

const entries = (html) => [...html.matchAll(/<a class="dropdown-item(?: active)?" href="([^"]+)">([^<]+)<\/a>/g)].map((match) => match[1] + ' | ' + match[2]);
const tutorials = entries(text['index.html'] || '');

for (const page of pages) {
    const own = entries(text[page]);
    if (own.length && own.join('\n') !== tutorials.join('\n')) { problem(page, 'its Tutorials dropdown differs from that of index.html'); }
    const circles = [...text[page].matchAll(/<a href="([^"]+)" class="featureContent">/g)].map((match) => match[1]);
    if (circles.length && circles.join('\n') !== tutorials.map((entry) => entry.split(' | ')[0]).join('\n')) { problem(page, 'its tutorial circles differ from the Tutorials dropdown'); }
}

// ---------------------------------------------------------------- pictures

function webpSize(file) {
    const data = fs.readFileSync(file).subarray(0, 40), kind = data.toString('latin1', 12, 16);
    if (kind === 'VP8X') { return [1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3)]; }
    if (kind === 'VP8 ') { return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff]; }
    if (kind === 'VP8L') { const bits = data.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
    throw new Error('not a WebP file: ' + file);
}

for (const page of pages) {
    const before = text[page];
    text[page] = before.replace(/<img\b[^>]*\bsrc="(images\/app\/[^"]+\.webp)"[^>]*>/g, (tag, src) => {
        const file = path.join(ROOT, src);
        if (!fs.existsSync(file)) { return tag; }
        if (!/\balt="[^"]+"/.test(tag)) { problem(page, 'no alt text: ' + src); }
        const [width, height] = webpSize(file).map((pixels) => Math.round(pixels / 2));
        const has = [(/\bwidth="(\d+)"/.exec(tag) || [])[1], (/\bheight="(\d+)"/.exec(tag) || [])[1]];
        if (Number(has[0]) === width && Number(has[1]) === height) { return tag; }
        if (!FIX || !has[0] || !has[1]) { problem(page, src + ' is ' + width + ' × ' + height + ', the page says ' + (has[0] || '?') + ' × ' + (has[1] || '?')); return tag; }
        fixed.push(page + ': ' + src + ' ' + has[0] + ' × ' + has[1] + ' → ' + width + ' × ' + height);
        return tag.replace(/\bwidth="\d+"/, 'width="' + width + '"').replace(/\bheight="\d+"/, 'height="' + height + '"');
    });
    if (text[page] !== before) { fs.writeFileSync(path.join(ROOT, page), text[page]); }
}

// ---------------------------------------------------------------- the FAQ's JSON-LD

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rarr: '→' };

function plain(html) {
    return html.replace(/<br\s*\/?>/g, ' ').replace(/<\/li>/g, ' ').replace(/<[^>]+>/g, '')
        .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (entity, name) => {
            if (name[0] === '#') { return String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)); }
            return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : entity;
        })
        .replace(/\s+/g, ' ').trim();
}

if (text['faq.html']) {
    const faq = text['faq.html'];
    // A question is a card: its title, then the answer up to the end of the card (an answer holds no <div> of its own)
    const cards = [...faq.matchAll(/<h5 class="card-title">([\s\S]*?)<\/h5>([\s\S]*?)<\/div>\s*<\/div>/g)];
    const wanted = {
        '@context': 'https://schema.org', '@type': 'FAQPage',
        mainEntity: cards.map((card) => ({ '@type': 'Question', name: plain(card[1]), acceptedAnswer: { '@type': 'Answer', text: plain(card[2]) } }))
    };
    const block = /(<script type="application\/ld\+json">\n)([\s\S]*?)(\n\s*<\/script>)/.exec(faq);
    let current = null;
    try { current = block && JSON.parse(block[2]); } catch (error) { problem('faq.html', 'its JSON-LD block is not valid JSON'); }
    if (!block) {
        problem('faq.html', 'no JSON-LD block');
    } else if (JSON.stringify(current) !== JSON.stringify(wanted)) {
        if (FIX) {
            const json = JSON.stringify(wanted, null, 2).split('\n').map((line) => '    ' + line).join('\n');
            fs.writeFileSync(path.join(ROOT, 'faq.html'), faq.replace(block[0], () => block[1] + json + block[3]));
            fixed.push('faq.html: JSON-LD written from its ' + cards.length + ' questions');
        } else {
            problem('faq.html', 'its JSON-LD block differs from the ' + cards.length + ' visible questions and answers (--fix writes it)');
        }
    }
}

// ---------------------------------------------------------------- the sitemap

const sitemapFile = path.join(ROOT, 'sitemap.xml');
if (fs.existsSync(sitemapFile)) {
    const listed = [...fs.readFileSync(sitemapFile, 'utf8').matchAll(/<loc>https:\/\/frametrail\.org\/([^<]*)<\/loc>/g)].map((match) => match[1]);
    for (const address of listed) {
        const file = address === '' ? 'index.html' : (address.endsWith('/') ? address + 'index.html' : address);
        if (!fs.existsSync(path.join(ROOT, file))) { problem('sitemap.xml', 'no such page: ' + address); }
    }
    for (const entry of tutorials) {
        const file = entry.split(' | ')[0];
        if (!listed.includes(file)) { problem('sitemap.xml', 'the tutorial ' + file + ' is not in it'); }
    }
}

// ---------------------------------------------------------------- the result

fixed.forEach((line) => console.log('fixed  ' + line));
problems.forEach((line) => console.log(line));
console.log(pages.length + ' pages, ' + tutorials.length + ' tutorials: ' + (problems.length ? problems.length + ' problem' + (problems.length === 1 ? '' : 's') : 'nothing wrong') + (fixed.length ? ', ' + fixed.length + ' fixed' : '') + '.');
process.exit(problems.length ? 1 : 0);
