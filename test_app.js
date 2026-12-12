const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { setImmediate } = require('node:timers/promises');
const { runInNewContext } = require('node:vm');

class Element extends EventTarget {
    children = [];
    dataset = {};
    get options() { return this.children; }
    reportValidity() { return true; }
    querySelectorAll() { return this.children; }
    replaceChildren(...children) { this.children = children; }
    append(child) { this.children.push(child); }
}

const loadPage = (fetch) => {
    const elements = {};
    const getElementById = (id) => elements[id] ??= new Element();
    runInNewContext(readFileSync(require.resolve('./static/app.js'), 'utf8'), {
        document: { getElementById, createElement: () => new Element() },
        window: new EventTarget(),
        location: { hostname: 'localhost' },
        matchMedia: () => ({ matches: true }),
        Option: Element, AbortController, FormData, URL, clearInterval, fetch,
    });
    elements.mediaUrl.value = 'https://example.test/media';
    return elements;
};

const startPage = async (fetch) => {
    const elements = loadPage(fetch);
    elements.inspectForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await setImmediate();
    elements.outputButtons.children[0].dispatchEvent(new Event('click'));
    await setImmediate();
    assert.equal(elements.downloadAnchor.href, '/downloads/first.mp3');
    return elements;
};

const media = { kind: 'media', title: 'Title', outputs: ['audio'] };
const ready = (name) => Response.json({
    status: 'ready', title: media.title, file: { name, mode: 'audio', extension: 'mp3', size_bytes: 5 },
});

const stall = (signal) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
});

const stopWaiting = async (page) => {
    assert.equal(page.mediaUrl.disabled, true);
    assert.equal(page.analyzeButton.disabled, false);
    assert.equal(page.analyzeButton.textContent, 'Stop waiting');
    const click = new Event('click', { cancelable: true });
    page.analyzeButton.dispatchEvent(click);
    assert.ok(click.defaultPrevented, 'Stopping must not also submit the form');
    await setImmediate();
    assert.equal(page.mediaUrl.disabled, false);
    assert.equal(page.analyzeButton.textContent, 'Analyze');
    assert.equal(page.statusRegion.dataset.tone, 'idle');
    assert.match(page.statusAnnouncer.textContent, /server may still/i);
};

test('stopping an inspection allows retrying the same URL or playlist item', async () => {
    const playlist = { kind: 'playlist', title: 'List', entries: [{ index: 1, title: 'Title' }] };
    const replies = [null, playlist, null, media];
    const page = loadPage(async (_path, { signal }) => {
        const reply = replies.shift();
        return reply ? Response.json(reply) : stall(signal);
    });
    const submit = () => page.inspectForm.dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    const heldEnter = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter', repeat: true });
    page.analyzeButton.dispatchEvent(heldEnter);
    assert.ok(heldEnter.defaultPrevented);
    page.analyzeButton.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    await setImmediate();
    await stopWaiting(page);
    assert.equal(page.mediaUrl.value, 'https://example.test/media');
    submit();
    await setImmediate();
    assert.equal(page.playlistBlock.hidden, false);

    const selectItem = () => {
        page.playlistSelect.value = '1';
        page.playlistSelect.dispatchEvent(new Event('change'));
    };
    selectItem();
    await stopWaiting(page);
    assert.equal(page.playlistSelect.disabled, false);
    assert.equal(page.playlistSelect.selectedIndex, 0);
    assert.equal(page.mediaTitle.textContent, playlist.title);
    selectItem();
    await setImmediate();
    assert.equal(page.mediaTitle.textContent, media.title);
    assert.equal(page.outputBlock.hidden, false);
});

test('stopping a stalled download response restores the previous file and output choices', async () => {
    const deleted = [];
    const replies = ['first.mp3', null, 'next.mp3'];
    const page = await startPage(async (path, { body, signal }) => {
        if (path === '/inspect') return Response.json(media);
        if (path === '/delete') {
            deleted.push(body.get('files'));
            return Response.json({});
        }
        const name = replies.shift();
        return name ? ready(name) : { ok: true, json: () => stall(signal) };
    });
    const output = page.outputButtons.children[0];
    output.dispatchEvent(new Event('click'));
    await setImmediate();
    await stopWaiting(page);
    assert.equal(output.disabled, false);
    assert.equal(page.readyBlock.hidden, false);
    assert.equal(page.downloadAnchor.href, '/downloads/first.mp3');
    assert.deepEqual(deleted, []);
    output.dispatchEvent(new Event('click'));
    await setImmediate();
    assert.equal(page.downloadAnchor.href, '/downloads/next.mp3');
    assert.deepEqual(deleted, ['first.mp3']);
});

test('a failed replacement keeps the last file until a different file is ready', async () => {
    const deleted = [];
    const results = [
        ready('first.mp3'),
        Response.json({ error: 'Busy' }, { status: 429 }),
        Response.json({ status: 'ready', title: 'Missing file' }),
        ready('first.mp3'),
        ready('next.mp3'),
    ];
    const page = await startPage(async (path, { body }) => {
        if (path === '/inspect') return Response.json(media);
        if (path === '/download') return results.shift();
        deleted.push(body.get('files'));
        return Response.json({});
    });
    const retry = async () => {
        page.outputButtons.children[0].dispatchEvent(new Event('click'));
        await setImmediate();
    };

    for (const reason of ['Busy', 'incomplete file information']) {
        await retry();
        assert.equal(page.statusRegion.dataset.tone, 'error');
        assert.ok(page.statusText.textContent.includes(reason));
        assert.equal(page.readyBlock.hidden, false);
        assert.equal(page.mediaTitle.textContent, media.title);
        assert.equal(page.downloadAnchor.href, '/downloads/first.mp3');
        assert.deepEqual(deleted, []);
    }
    await retry();
    assert.deepEqual(deleted, []);
    await retry();
    assert.equal(page.downloadAnchor.href, '/downloads/next.mp3');
    assert.deepEqual(deleted, ['first.mp3']);
});

test('cleanup can remain pending while the next inspection completes', async () => {
    const deleted = [];
    const page = await startPage(async (path, { body }) => {
        if (path === '/inspect') return Response.json(media);
        if (path === '/download') return ready('first.mp3');
        deleted.push(body.get('files'));
        return new Promise(() => {});
    });
    page.inspectForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await setImmediate();
    assert.deepEqual(deleted, ['first.mp3']);
    assert.equal(page.readyBlock.hidden, true);
    assert.equal(page.analyzeButton.disabled, false);
    assert.equal(page.statusRegion.dataset.tone, 'ready');
});
