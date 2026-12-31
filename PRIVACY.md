# Privacy

The MD-7 Editor runs entirely in your browser. Your cards, samples, sets, patches and settings stay
in the browser's own storage and in the folders you open, and what your MD-7 sends over MIDI stays
in the page. None of it is uploaded.

## Recording

Record on the Samples screen uses your microphone or audio interface. The editor turns it on only
after you press Record, once your browser has your permission, and turns it off when the take ends
or the window closes. What you record is saved with your other samples, in this browser's storage.

## Page views

The live site counts page views with
[Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/), to show whether the editor
and each of its screens are used, and so what to improve. Cloudflare also hosts the site. For each
screen you open, it receives:

- the screen's address, such as `/samples`, and the page you came from, both without anything after
  a `?` or `#`;
- how quickly the page loaded and responded, and which part of the page (a button, say) each timing
  is about;
- your browser and operating system, their versions, and how much memory the page uses;
- your IP address, as any web request carries. Cloudflare reports the country.

The counting sets no cookies and stores nothing in your browser. The editor adds no events of its own, and
file, sample, set and MIDI device names are never sent.

## Offline use

Your browser keeps a copy of the editor's own files, so it opens with no connection. That copy holds
nothing of yours, and nothing about you is sent to make it. With a connection, the browser asks the
site whether there is a newer version. Pages opened without a connection aren't counted, then or
later.

## Turning page views off

Open the editor's **Settings** and switch off **Count my visits**. It stops at once, and the browser
remembers your choice for later visits. If your browser has Do Not Track on, it starts switched off.
While it is off, later visits don't load Cloudflare's script at all.

Blocking the script doesn't affect the editor, and copies you build yourself don't include it.
Cloudflare handles what it receives under
[its privacy policy](https://www.cloudflare.com/privacypolicy/).
