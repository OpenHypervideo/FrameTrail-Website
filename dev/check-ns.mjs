/*
 * Lists the frametrail: terms the published schemas use ("frametrail:<name>" in any schemas/1/**\/*.schema.json) that the namespace page does not document (no id="term-<name>" in ns/index.html), and the terms that hold a JSON object but are not typed @json in ns/context.jsonld (a JSON-LD processor would drop their contents).
 *
 *     node dev/check-ns.mjs           # exit 1 when something is missing
 *     node dev/check-ns.mjs --fix     # adds what is missing, from the schemas: a row per term at the end of the vocabulary table of ns/index.html (where the term is used, what it holds, the schema's own description), and the @json typing in ns/context.jsonld
 *
 * The update workflow runs --fix on the branch of its pull request, so a FrameTrail release that adds a term arrives with its row. A row made this way is a draft in the schema's words: read it in the pull request, and bring section 2 of ns/index.html (which shows the context document) in line by hand when the context changed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = process.argv.includes('--fix');
const SCHEMAS = path.join(ROOT, 'schemas/1'), PAGE = path.join(ROOT, 'ns/index.html'), CONTEXT = path.join(ROOT, 'ns/context.jsonld');

function schemaFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { return schemaFiles(file); }
        return entry.name.endsWith('.schema.json') ? [file] : [];
    });
}

const schemas = Object.fromEntries(schemaFiles(SCHEMAS).map((file) => [path.relative(SCHEMAS, file), JSON.parse(fs.readFileSync(file, 'utf8'))]));

// A definition with the $ref it consists of followed (within the published schemas)
function resolve(definition, file) {
    if (!definition || typeof definition.$ref !== 'string') { return definition || {}; }
    const [target, pointer] = definition.$ref.split('#');
    const name = target ? path.normalize(path.join(path.dirname(file), target)) : file;
    let found = schemas[name];
    for (const part of (pointer || '').split('/').filter(Boolean)) { found = found && found[part]; }
    return Object.assign({}, resolve(found, name), definition);
}

// Every place a schema defines a frametrail: property: { name: [{ where, definition }] }
const terms = {};
const ITEMS = { overlay: 'Overlay', codeSnippet: 'Code Snippet', annotation: 'Annotation', resource: 'Resource', selector: 'Selector' };

function walk(node, file, trail) {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, file, trail)); return; }
    if (!node || typeof node !== 'object') { return; }
    for (const [key, value] of Object.entries(node)) {
        const term = /^frametrail:([A-Za-z0-9_-]+)$/.exec(key);
        if (term && value && typeof value === 'object' && !Array.isArray(value)) {
            const owner = [...trail].reverse().find((part) => ITEMS[part]);
            (terms[term[1]] = terms[term[1]] || []).push({ where: owner ? ITEMS[owner] : file.replace(/\.schema\.json$/, ''), definition: resolve(value, file) });
        }
        walk(value, file, trail.concat(key));
    }
}
Object.entries(schemas).forEach(([file, schema]) => walk(schema, file, []));

const used = new Set();
for (const file of Object.keys(schemas)) {
    for (const [, name] of JSON.stringify(schemas[file]).matchAll(/"frametrail:([A-Za-z0-9_-]+)"/g)) { used.add(name); }
}

let page = fs.readFileSync(PAGE, 'utf8'), context = fs.readFileSync(CONTEXT, 'utf8');
const documented = new Set([...page.matchAll(/id="term-([^"]+)"/g)].map((match) => match[1]));
const typed = JSON.parse(context)['@context'];

const types = (definition) => [].concat(definition.type || []).filter((type) => type !== 'null');
const holdsObject = (name) => (terms[name] || []).some((use) => types(use.definition).includes('object'));

const missing = [...used].filter((name) => !documented.has(name)).sort();
const untyped = [...used].filter((name) => holdsObject(name) && !typed['frametrail:' + name]).sort();
const done = [];

if (FIX) {

    const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const RANGES = { object: 'JSON Object', array: 'JSON Array', boolean: 'Boolean', string: 'String', number: 'Number', integer: 'Number' };

    for (const name of missing.slice()) {
        const uses = terms[name] || [];
        if (!uses.length) { continue; }   // named in a schema, but defined nowhere: left to a person
        const definition = uses.find((use) => use.definition.description) ? uses.find((use) => use.definition.description).definition : uses[0].definition;
        const where = [...new Set(uses.map((use) => use.where))].join(', ');
        const range = types(definition).map((type) => RANGES[type] || type).join(' or ') + (definition.enum ? ' (' + definition.enum.filter((value) => value !== null).map((value) => '<code>' + escape(value) + '</code>').join(', ') + ')' : '');
        const row = '                <tr id="term-' + name + '">\n'
                  + '                    <td class="term-name">frametrail:' + name + '</td>\n'
                  + '                    <td class="term-iri">…ns/' + name + '</td>\n'
                  + '                    <td>Annotation (' + escape(where) + ')</td>\n'
                  + '                    <td>' + (range || '—') + '</td>\n'
                  + '                    <td>\n'
                  + '                        ' + escape(definition.description || 'No description in the schemas yet.') + '\n'
                  + '                    </td>\n'
                  + '                </tr>\n';
        // At the end of the vocabulary table: the first table body after the heading of section 3
        const section = page.indexOf('<section id="vocabulary">'), end = page.indexOf('            </tbody>', section);
        if (section === -1 || end === -1) { console.log('ns/index.html has no vocabulary table to add frametrail:' + name + ' to.'); continue; }
        page = page.slice(0, end) + row + page.slice(end);
        missing.splice(missing.indexOf(name), 1);
        done.push('added a row for frametrail:' + name + ' to ns/index.html');
    }

    for (const name of untyped.slice()) {
        // After the last term that is typed @json already, in the file's own form
        const lines = context.split('\n'), last = lines.map((line) => /"@type":\s*"@json"/.test(line)).lastIndexOf(true);
        if (last === -1) { console.log('ns/context.jsonld has no @json term to add frametrail:' + name + ' after.'); continue; }
        lines.splice(last + 1, 0, '    "frametrail:' + name + '": { "@type": "@json" },');
        context = lines.join('\n');
        JSON.parse(context);
        untyped.splice(untyped.indexOf(name), 1);
        done.push('typed frametrail:' + name + ' as @json in ns/context.jsonld (section 2 of ns/index.html shows the context: bring it in line)');
    }

    if (done.length) { fs.writeFileSync(PAGE, page); fs.writeFileSync(CONTEXT, context); }
}

done.forEach((line) => console.log('fixed: ' + line));
if (missing.length) { console.log('Terms the schemas use that ns/index.html does not document: ' + missing.map((name) => 'frametrail:' + name).join(', ')); }
if (untyped.length) { console.log('Terms that hold a JSON object but are not typed @json in ns/context.jsonld: ' + untyped.map((name) => 'frametrail:' + name).join(', ')); }
if (missing.length || untyped.length) { process.exit(1); }
console.log('ns/index.html documents all ' + used.size + ' frametrail: terms the schemas use' + (done.length ? ' now: read the new rows, they are drafts in the schemas\' words.' : '.'));
