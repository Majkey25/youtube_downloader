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
    removeAttribute(key) { delete this[key]; }
    querySelectorAll() { return this.children; }
    replaceChildren(...children) { this.children = children; }
    append(child) { this.children.push(child); }
}

const loadPage = (fetch, hostname = 'localhost') => {
    const elements = {};
    const getElementById = (id) => elements[id] ??= new Element();
    runInNewContext(readFileSync(require.resolve('./static/app.js'), 'utf8'), {
        document: { getElementById, createElement: () => new Element() },
        window: new EventTarget(),
        location: { hostname },
        matchMedia: () => ({ matches: true }),
        Option: Element, AbortController, Blob, FormData, URL, clearInterval, fetch,
    });
    elements.mediaUrl.value = 'https://example.test/media';
    return elements;
};

const direct = 'https://upload.wikimedia.org/example/clip.mp4';
const type = { 'content-type': 'video/mp4' };
const paste = (page, url) => {
    page.mediaUrl.value = url;
    page.mediaUrl.dispatchEvent(new Event('input'));
};
const getOriginal = async (page) => {
    page.directButton.dispatchEvent(new Event('click'));
    await setImmediate();
};

test('YouTube offers only official links alongside Analyze, including after a verification error', async () => {
    const calls = [];
    const page = loadPage(async (path) => {
        calls.push(path);
        return Response.json({ error: 'YouTube requires verification.' }, { status: 422 });
    });
    for (const url of ['https://youtu.be/abcdefghijk?si=test', 'https://www.youtube.com/shorts/abcdefghijk',
        'https://youtu.be/abcdefghijk/', 'https://youtube.com/watch/?v=abcdefghijk',
        'https://www.youtube-nocookie.com/embed/abcdefghijk']) {
        paste(page, url);
        assert.equal(page.watchVideo.href, 'https://www.youtube.com/watch?v=abcdefghijk');
        assert.equal(page.youtubeOptions.hidden, false);
        assert.equal(page.directOption.hidden, true);
    }
    assert.deepEqual(calls, []);
    page.inspectForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await setImmediate();
    assert.deepEqual(calls, ['/inspect']);
    assert.match(page.statusText.textContent, /requires verification/);
    assert.equal(page.youtubeOptions.hidden, false);
    for (const url of [
        'https://youtu.be.example.org/abcdefghijk',
        'https://www.youtube.com/watch?v=abcdefghijk&v=12345678901',
        'https://www.youtube.com/embed/videoseries?list=test',
        'https://www.youtube-nocookie.com/embed/live_stream?channel=test',
    ]) {
        paste(page, url);
        assert.equal(page.youtubeOptions.hidden, true, url);
    }
});

test('a YouTube verification error shows local commands for exactly that video', async () => {
    const verification = { error: "YouTube requires verification this server can't complete." };
    let reply = verification;
    const respond = async () => Response.json(reply, { status: reply.error ? 422 : 200 });
    const submit = async (page) => {
        page.inspectForm.dispatchEvent(new Event('submit', { cancelable: true }));
        assert.equal(page.localHelp.hidden, true, 'A new request must close the panel');
        await setImmediate();
    };
    const analyze = async (page, url) => {
        paste(page, url);
        assert.equal(page.localHelp.hidden, true, 'A changed URL must close the panel');
        await submit(page);
    };
    const page = loadPage(respond, 'example.test');
    const video = 'https://www.youtube.com/watch?v=abcdefghijk';
    for (const [url, target] of [
        ['https://youtu.be/abcdefghijk?si=$(calc)', video],
        [`${video}&list=test`, 'PASTE_VIDEO_LINK_HERE'],
        ['https://www.youtube.com/playlist?list=$(calc)', 'PASTE_VIDEO_LINK_HERE'],
    ]) {
        await analyze(page, url);
        assert.equal(page.localHelp.hidden, false);
        assert.equal(page.videoCommand.textContent, `yt-dlp -P "~/Downloads" -t mp4 "${target}"`);
        assert.equal(page.audioCommand.textContent, `yt-dlp -P "~/Downloads" -t mp3 "${target}"`);
    }
    await submit(page);
    assert.equal(page.localHelp.hidden, false);
    const local = loadPage(respond, '127.0.0.1');
    await analyze(local, video);
    assert.equal(local.localHelp.hidden, true, 'The installed app must not advertise itself');
    reply = { error: 'Busy' };
    await analyze(page, video);
    assert.equal(page.localHelp.hidden, true);
    reply = media;
    await analyze(page, video);
    assert.equal(page.localHelp.hidden, true);
    reply = verification;
    page.outputButtons.children[0].dispatchEvent(new Event('click'));
    await setImmediate();
    assert.equal(page.localHelp.hidden, false, 'A failed download must show the panel too');
});

test('the original stays in the browser and is released on a URL change', async () => {
    const calls = [];
    const page = loadPage(async (path, options) => {
        calls.push([path, options.credentials, options.referrerPolicy, options.redirect, options.mode, options.cache]);
        return new Response('test bytes', { headers: type });
    });
    const urlWithAccent = direct.replace('clip', 'P%C5%99%C3%ADklad');
    paste(page, urlWithAccent);
    assert.equal(page.directOption.hidden, false);
    assert.deepEqual(calls, []);
    await getOriginal(page);
    assert.deepEqual(calls, [[urlWithAccent, 'omit', 'no-referrer', 'error', 'cors', 'no-store']]);
    assert.equal(page.downloadAnchor.download, 'Příklad.mp4');
    const url = page.downloadAnchor.href;
    assert.equal(await (await fetch(url)).text(), 'test bytes');
    page.downloadAnchor.dispatchEvent(new Event('click'));
    paste(page, 'https://example.test/other');
    await assert.rejects(fetch(url));
    assert.equal(page.readyBlock.hidden, true);
    assert.equal(calls.length, 1);
});

test('other hosts, credentials, query strings, network addresses and unsupported types stay out', async () => {
    const page = loadPage(assert.fail);
    for (const url of [direct + '?key=abc', direct + '#fragment', direct + '.html',
        direct.replace('https', 'http'), direct.replace('upload', 'user:pass@upload'),
        direct.replace('.org', '.org:8443'), direct.replace('.org', '.org.example.com'),
        'https://127.0.0.1/file.mp4', 'https://www.youtube.com/video.mp4']) {
        paste(page, url);
        assert.equal(page.directOption.hidden, true, url);
    }
});

test('a canceled request or a bad response never triggers a second request', async () => {
    let calls = 0;
    const results = [
        new Response('not media'), new Response('', { headers: type }),
        new Response('part', { headers: type, status: 206 }),
        new Response('video', { headers: { ...type, 'content-length': '226492417' } }),
        { status: 200, headers: new Headers(type), body: { getReader: () => ({
            read: async () => ({ value: { byteLength: 226492417 } }),
        }) } },
    ];
    const page = loadPage(async (_, { signal }) => results[calls++] || stall(signal));
    paste(page, direct);
    for (let index = 0; index < results.length; index += 1) {
        await getOriginal(page);
        assert.equal(page.statusRegion.dataset.tone, 'error');
        assert.equal(page.downloadAnchor.href, undefined);
        assert.equal(calls, index + 1);
    }
    await getOriginal(page);
    assert.equal(page.analyzeButton.textContent, 'Cancel');
    page.analyzeButton.dispatchEvent(new Event('click', { cancelable: true }));
    await setImmediate();
    assert.match(page.statusText.textContent, /CANCELED/);
    assert.equal(page.mediaUrl.disabled, false);
    assert.equal(calls, results.length + 1);
});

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
