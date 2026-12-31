# Furniture assembly site

A one-page website with a quote form, online booking and a private admin page. Everything runs on your own computer or server. No outside form, booking or analytics services.

## Start it

You need [Node.js](https://nodejs.org) 24 or newer. Open a terminal in this folder and run:

```
npm start
```

That one command installs what is missing, builds the pages and starts the site and its backend.

- Site: http://localhost:3000
- Admin: http://localhost:3000/admin

Press `Ctrl+C` to stop. If the terminal does not know `npm`, close it, open a new one and try again.

## Set the admin password

1. The first `npm start` creates a file called `.env`.
2. Open it and type a password of at least 10 characters after `ADMIN_PASSWORD=`. Use quotes if it contains spaces or `#`.
3. Stop the site and run `npm start` again.

The admin page stays locked until this is done. `.env` is never added to git.

## Using the admin page

- **Bookings to confirm:** a new booking holds its time but is not final. Call the client, then press Confirm or Decline. Declining opens the time again.
- **New quote requests:** the name, phone, description and photo. Mark as done when you have replied.
- **Block days or hours:** for days off, or jobs agreed by phone. Bookings you already have stay as they are.

There are no email or text alerts, so check this page often. While it is open, it shows a note when something new arrives.

## Change the content

| What | Where |
| --- | --- |
| Name, phone, WhatsApp, email, web address, service area | `site.config.mjs` |
| Working hours, booking days and times | `site.config.mjs` |
| Services, questions and answers, reviews | `site.config.mjs` |
| Photos of your work | `src/photos/gallery/` |
| Your own photo | `src/photos/about/` |
| Privacy policy | `src/pages/privacy.astro` |
| Picture shown when the link is shared | `public/og.png` (1200 × 630) |

Run `npm start` again after a change.

**Photos:** delete the `sample` files and put in your own JPG, PNG or WebP files. They are resized for you. The file name becomes the description that Google and screen readers use, so name them well: `1-white-wardrobe-with-mirror.jpg`. The number sets the order. Three photos fit the layout best.

**Reviews:** the section is hidden while the list is empty. Add only real ones.

## Before the site goes public

1. Put the real details, web address and photos in, and read the privacy policy.
2. In `site.config.mjs`, change `noindex: true` to `noindex: false`. Until then Google is told not to list the site.
3. Run `npm test`.

## Put it online later

The site needs a host that runs Node.js all the time and keeps files on a permanent disk, such as a small virtual server. Hosts for static pages only, such as Netlify, cannot run the bookings database.

On the server, set these in `.env`:

```
ADMIN_PASSWORD=...
HOST=0.0.0.0
SECURE=1
TRUST_PROXY=1
```

- `SECURE=1` needs https. Without https you cannot sign in to the admin page.
- Use `TRUST_PROXY=1` only when a proxy (nginx, Caddy or the host's own) sits in front of the site. Without a proxy it would let visitors get around the request limits.

## Backup

Requests, bookings and photos are in the `data` folder. Stop the site and copy the whole folder. It holds clients' names and phone numbers, so keep the copy private. It is never added to git.

## Tests

`npm test` builds the site, tests the backend, then clicks through the site in Chrome on a desktop and a phone screen. It uses a temporary database, so your own data is not touched. Google Chrome must be installed.

## How it is built

- `src/`: pages (Astro and Tailwind CSS) and the scripts for the animation and forms
- `server/`: the backend (Node.js with its built-in SQLite)
- `shared/`: phone number rules used by both
- `tests/`: automatic tests
- `mockups/`: earlier designs, not part of the site
